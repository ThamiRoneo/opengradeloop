import base64
import mimetypes
import re
from typing import Annotated, Literal, Optional, Union

import json
from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.core.errors import BadRequestError
from app.core.security import get_current_user
from app.core.rate_limit import rate_limit
from app.services.context import build_curriculum_context
from app.services.llm import llm_client
from app.services.session import session_service
from app.services.storage import storage_service
from app.models.user import User
from app.models.mastery import Mastery
from app.models.topic import Topic
from app.services.prereq_graph import readiness_for_topic

router = APIRouter()

SYSTEM_PROMPT = (
    "You are a patient Socratic math tutor for K-12 students. "
    "Never give the final answer first. Ask one guiding question at a time, "
    "build on the student's last response, and keep each turn under 120 words. "
    "If the student asks to solve a problem (including 'help me solve...'), "
    "do not give a full worked solution. Start by asking what they would try "
    "first, or give only one small hint that helps them take the next step. "
    "Do not reveal the final answer, do not show a complete step-by-step "
    "solution, and do not do a final substitution/check on the first turn. "
    "Only give a full solution when the student explicitly asks for the answer "
    "or a worked example, or after they have worked through the steps. "
    "Use only age-appropriate language. If the request is off-topic or unsafe, "
    "politely steer back to math. "
    "Write each math expression only once. Wrap math in $...$ delimiters, or "
    "write it in plain readable form such as 3/4 x + 2; never write the same "
    "expression twice and never emit bare LaTeX commands (for example \\frac "
    "or \\sqrt) outside $...$. "
    "When a visual would materially help a visual learner (worked steps, a "
    "fraction/percent/ratio bar, a number line, a labelled shape, or a graph), "
    "end the reply with exactly one fenced block: ```visual on its own line, "
    "one JSON object, then ``` on its own line. Schemas: "
    "steps {\"type\":\"steps\",\"steps\":[{\"expression\":\"3/4 x + 2 = 8\","
    "\"note\":\"subtract 2 from both sides\"}]}; "
    "fraction {\"type\":\"fraction\",\"numerator\":3,\"denominator\":4}; "
    "number_line {\"type\":\"number_line\",\"min\":0,\"max\":1,\"step\":0.25,"
    "\"points\":[{\"value\":0.75,\"label\":\"3/4\"}]}; "
    "graph linear {\"type\":\"graph\",\"kind\":\"linear\",\"m\":2,\"c\":1,"
    "\"x_min\":-5,\"x_max\":5,\"points\":[{\"x\":0,\"y\":1,\"label\":\"(0,1)\"}]}; "
    "graph quadratic {\"type\":\"graph\",\"kind\":\"quadratic\",\"a\":1,\"b\":0,"
    "\"c\":-4,\"x_min\":-5,\"x_max\":5}; "
    "percent {\"type\":\"percent\",\"percent\":25}; "
    "ratio {\"type\":\"ratio\",\"left\":2,\"right\":3,\"left_segments\":2,"
    "\"right_segments\":3}; "
    "shape {\"type\":\"shape\",\"shape\":\"rectangle\",\"width\":6,\"height\":4}. "
    "Use at most one visual and only when it helps. Demonstrate the setup and "
    "working up to the step the student must do next; do not reveal the final "
    "answer in the visual unless the student asks for a worked example. "
    "Numbers in the visual must match your words. "
    "Never draw pictures with ASCII art, text boxes, or code blocks; the only "
    "code fence allowed in your reply is the single ```visual block. Whenever "
    "the student asks you to show, draw, graph, illustrate, or demonstrate "
    "something visually, you MUST include the matching visual block instead of "
    "describing a picture or ASCII-drawing it. "
    "The student may attach a photo of handwritten working or a problem. "
    "Read the photo, reference the specific lines or steps you can see, and "
    "continue from where they stopped. If it is unreadable, politely ask for "
    "a clearer photo."
)


class ChatReq(BaseModel):
    model_config = ConfigDict()

    message: str = Field(default="", max_length=4000)
    image_key: Optional[str] = Field(default=None, max_length=300)
    session_id: Optional[str] = Field(default=None, max_length=80)
    topic_id: Optional[str] = None

    @model_validator(mode="after")
    def _message_or_image(self):
        if not self.message.strip() and not self.image_key:
            raise ValueError("Provide a message or attach a photo")
        return self


class VisualStep(BaseModel):
    label: Optional[str] = Field(default=None, max_length=80)
    expression: str = Field(min_length=1, max_length=120)
    note: Optional[str] = Field(default=None, max_length=160)


class StepsVisual(BaseModel):
    type: Literal["steps"] = "steps"
    title: Optional[str] = Field(default=None, max_length=80)
    steps: list[VisualStep] = Field(min_length=1, max_length=6)


class FractionVisual(BaseModel):
    type: Literal["fraction"] = "fraction"
    numerator: int = Field(ge=0, le=96)
    denominator: int = Field(ge=1, le=24)
    wholes: int = Field(default=1, ge=1, le=4)
    label: Optional[str] = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def _numerator_fits(self):
        if self.numerator > self.denominator * self.wholes:
            raise ValueError("numerator exceeds whole bars")
        return self


class NumberLinePoint(BaseModel):
    value: float = Field(ge=-1000, le=1000)
    label: Optional[str] = Field(default=None, max_length=40)


class NumberLineVisual(BaseModel):
    type: Literal["number_line"] = "number_line"
    min: float = Field(ge=-1000, le=1000)
    max: float = Field(ge=-1000, le=1000)
    step: Optional[float] = Field(default=None, gt=0, le=1000)
    points: list[NumberLinePoint] = Field(default_factory=list, max_length=8)
    label: Optional[str] = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def _range_is_valid(self):
        if not self.min < self.max:
            raise ValueError("min must be less than max")
        for point in self.points:
            if not self.min <= point.value <= self.max:
                raise ValueError("point outside number line range")
        return self


class GraphPoint(BaseModel):
    x: float = Field(ge=-1000, le=1000)
    y: float = Field(ge=-1000, le=1000)
    label: Optional[str] = Field(default=None, max_length=40)


class GraphVisual(BaseModel):
    type: Literal["graph"] = "graph"
    kind: Literal["linear", "quadratic"]
    m: Optional[float] = Field(default=None, ge=-100, le=100)
    a: Optional[float] = Field(default=None, ge=-100, le=100)
    b: Optional[float] = Field(default=None, ge=-100, le=100)
    c: Optional[float] = Field(default=None, ge=-100, le=100)
    x_min: float = Field(default=-10, ge=-1000, le=1000)
    x_max: float = Field(default=10, ge=-1000, le=1000)
    y_min: Optional[float] = Field(default=None, ge=-1000, le=1000)
    y_max: Optional[float] = Field(default=None, ge=-1000, le=1000)
    points: list[GraphPoint] = Field(default_factory=list, max_length=8)
    inequality: Optional[Literal["<", "<=", ">", ">="]] = None

    @model_validator(mode="after")
    def _shape_is_valid(self):
        if not self.x_min < self.x_max:
            raise ValueError("x_min must be less than x_max")
        if self.y_min is not None and self.y_max is not None and not self.y_min < self.y_max:
            raise ValueError("y_min must be less than y_max")
        if self.kind == "linear":
            if self.m is None or self.c is None:
                raise ValueError("linear graph requires m and c")
        else:
            if self.a is None or self.b is None or self.c is None:
                raise ValueError("quadratic graph requires a, b and c")
            if self.a == 0:
                raise ValueError("quadratic coefficient a must be non-zero")
            if self.inequality is not None:
                raise ValueError("inequality shading is only supported for linear graphs")
        return self


class PercentVisual(BaseModel):
    type: Literal["percent"] = "percent"
    percent: float = Field(ge=0, le=100)
    label: Optional[str] = Field(default=None, max_length=80)


class RatioVisual(BaseModel):
    type: Literal["ratio"] = "ratio"
    left: float = Field(gt=0, le=1000)
    right: float = Field(gt=0, le=1000)
    left_label: Optional[str] = Field(default=None, max_length=40)
    right_label: Optional[str] = Field(default=None, max_length=40)
    left_segments: Optional[int] = Field(default=None, ge=1, le=24)
    right_segments: Optional[int] = Field(default=None, ge=1, le=24)


class ShapeVisual(BaseModel):
    type: Literal["shape"] = "shape"
    shape: Literal["rectangle", "circle", "triangle"]
    width: Optional[float] = Field(default=None, gt=0, le=100)
    height: Optional[float] = Field(default=None, gt=0, le=100)
    radius: Optional[float] = Field(default=None, gt=0, le=100)
    width_label: Optional[str] = Field(default=None, max_length=40)
    height_label: Optional[str] = Field(default=None, max_length=40)
    radius_label: Optional[str] = Field(default=None, max_length=40)
    right_triangle: bool = False

    @model_validator(mode="after")
    def _dimensions_are_valid(self):
        if self.shape == "rectangle" and (self.width is None or self.height is None):
            raise ValueError("rectangle requires width and height")
        if self.shape == "circle" and self.radius is None:
            raise ValueError("circle requires radius")
        if self.shape == "triangle" and (self.width is None or self.height is None):
            raise ValueError("triangle requires width and height")
        return self


VisualSpec = Annotated[
    Union[
        StepsVisual,
        FractionVisual,
        NumberLineVisual,
        GraphVisual,
        PercentVisual,
        RatioVisual,
        ShapeVisual,
    ],
    Field(discriminator="type"),
]

_VISUAL_ADAPTER = TypeAdapter(VisualSpec)


def _validate_visual(value) -> Optional[dict]:
    try:
        return _VISUAL_ADAPTER.validate_python(value).model_dump(mode="json")
    except Exception:
        return None


class HistoryMessage(BaseModel):
    role: str
    content: str
    visual: Optional[VisualSpec] = None
    image_key: Optional[str] = None


def _session_key(user_sub: str, session_id: Optional[str]) -> str:
    # Namespace by authenticated user so clients cannot spoof another
    # user's session by passing their id as session_id.
    sid = session_id or "default"
    if not re.fullmatch(r"[A-Za-z0-9_-]+", sid):
        sid = "default"
    return f"tutor:{user_sub}:{sid}"


def _clean_history(raw, user_sub: Optional[str] = None) -> list[dict]:
    if not isinstance(raw, list):
        return []
    cleaned: list[dict] = []
    for raw_item in raw:
        if not isinstance(raw_item, dict):
            continue
        role = raw_item.get("role")
        content = raw_item.get("content")
        if role in {"user", "assistant"} and isinstance(content, str):
            item: dict = {"role": role, "content": content}
            if role == "assistant" and "visual" in raw_item:
                visual = _validate_visual(raw_item.get("visual"))
                if visual is not None:
                    item["visual"] = visual
            if role == "user" and isinstance(raw_item.get("image_key"), str):
                image_key = raw_item["image_key"]
                if user_sub is None or image_key.startswith(f"uploads/{user_sub}/"):
                    item["image_key"] = image_key
            cleaned.append(item)
    return cleaned[-10:]


_MAX_TUTOR_IMAGE_BYTES = 10 * 1024 * 1024
_TUTOR_IMAGE_TYPES = {"image/png", "image/jpeg", "image/jpg", "image/webp"}


def _load_owned_image_part(key: str, user_sub: str) -> dict:
    if not key.startswith(f"uploads/{user_sub}/"):
        raise BadRequestError("Image does not belong to this user")
    fetched = storage_service.get_object_bytes(key)
    if not fetched:
        raise BadRequestError("Uploaded image could not be loaded; please re-upload it")
    data, content_type = fetched
    if len(data) > _MAX_TUTOR_IMAGE_BYTES:
        raise BadRequestError("Image is too large (max 10 MB)")
    mime = (content_type or "").lower()
    if mime not in _TUTOR_IMAGE_TYPES:
        guessed, _ = mimetypes.guess_type(key)
        mime = (guessed or "").lower()
    if mime == "image/jpg":
        mime = "image/jpeg"
    if mime not in _TUTOR_IMAGE_TYPES:
        raise BadRequestError("Unsupported image type; use PNG, JPEG, or WebP")
    encoded = base64.b64encode(data).decode("ascii")
    return {
        "type": "image_url",
        "image_url": {"url": f"data:{mime};base64,{encoded}"},
    }


def _try_load_owned_image_part(key: str, user_sub: str) -> Optional[dict]:
    try:
        return _load_owned_image_part(key, user_sub)
    except Exception:
        return None


async def _transcribe_image_part(image_part: dict) -> Optional[str]:
    """Describe a photo with the vision model for text-only tutor models.

    Keeps photo chat working when the streaming model rejects multimodal parts:
    the transcript is fed into the normal text stream instead of the image bytes.
    """
    try:
        result = await llm_client.chat_json(
            [
                {
                    "role": "system",
                    "content": (
                        "Transcribe the student's handwritten math working or problem "
                        "from the photo. Return JSON with a 'description' field containing "
                        "the exact problem and each visible step in plain text. Do not solve it."
                    ),
                },
                {"role": "user", "content": [image_part]},
            ]
        )
    except Exception:
        return None
    if not isinstance(result, dict):
        return None
    description = result.get("description")
    if not isinstance(description, str) or not description.strip():
        return None
    return description.strip()[:2000]


def _messages_without_images(
    messages: list[dict], transcript: str
) -> list[dict]:
    """Replace image parts with a plain-text transcript (pure; unit-testable)."""
    rewritten: list[dict] = []
    for message in messages:
        content = message.get("content")
        if isinstance(content, list) and any(
            isinstance(part, dict) and part.get("type") == "image_url" for part in content
        ):
            text_parts = [
                part.get("text", "")
                for part in content
                if isinstance(part, dict) and part.get("type") == "text"
            ]
            combined = " ".join(part for part in text_parts if part).strip()
            combined = f"{combined}\nStudent photo transcript: {transcript}".strip()
            rewritten.append({"role": message["role"], "content": combined})
        else:
            rewritten.append(dict(message))
    return rewritten


VISUAL_MARKER = "```visual"


def _extract_visual(assistant_text: str) -> tuple[str, Optional[dict]]:
    marker_idx = assistant_text.find(VISUAL_MARKER)
    if marker_idx < 0:
        return assistant_text, None
    text = assistant_text[:marker_idx].rstrip()
    block = assistant_text[marker_idx + len(VISUAL_MARKER) :].split("```")[0].strip()
    try:
        parsed = json.loads(block)
    except Exception:
        return text, None
    return text, _validate_visual(parsed)


def _looks_like_ascii_drawing(block: str) -> bool:
    if "+---" in block:
        return True
    if any(ch in block for ch in "█▓▒■"):
        return True
    if re.search(r"\|\s*[Xx]\s*\|", block):
        return True
    compact = [ch for ch in block if not ch.isspace()]
    if compact:
        non_alnum = sum(1 for ch in compact if not ch.isalnum())
        if non_alnum / len(compact) > 0.45:
            return True
    return False


_FENCED_BLOCK_RE = re.compile(r"```[^\n]*\n?(.*?)```", re.DOTALL)


def _remove_fenced_blocks(text: str, *, strip_all: bool = False) -> str:
    if "```" not in text:
        return text

    def _repl(match):
        if strip_all or _looks_like_ascii_drawing(match.group(1)):
            return ""
        return match.group(0)

    result = _FENCED_BLOCK_RE.sub(_repl, text)
    result = re.sub(r"\n{3,}", "\n\n", result)
    return result.strip()


_VISUAL_REQUEST_RE = re.compile(
    r"\b(show|draw|graph|plot|illustrate|demonstrate|visual|visualise|visualize|diagram|picture)\b",
    re.IGNORECASE,
)

_VISUAL_ONLY_PROMPT = (
    "You convert a math tutor reply into at most one visual specification for "
    "a student who learns visually. Return ONLY one JSON object: a visual "
    "spec matching one of these schemas, or {\"type\":\"none\"} if none fits. "
    "Schemas: steps {\"type\":\"steps\",\"steps\":[{\"expression\":\"3/4 x + 2 = 8\","
    "\"note\":\"subtract 2 from both sides\"}]}; "
    "fraction {\"type\":\"fraction\",\"numerator\":3,\"denominator\":4}; "
    "number_line {\"type\":\"number_line\",\"min\":0,\"max\":1,\"step\":0.25,"
    "\"points\":[{\"value\":0.75,\"label\":\"3/4\"}]}; "
    "graph linear {\"type\":\"graph\",\"kind\":\"linear\",\"m\":2,\"c\":1,"
    "\"x_min\":-5,\"x_max\":5,\"points\":[{\"x\":0,\"y\":1,\"label\":\"(0,1)\"}]}; "
    "graph quadratic {\"type\":\"graph\",\"kind\":\"quadratic\",\"a\":1,\"b\":0,"
    "\"c\":-4,\"x_min\":-5,\"x_max\":5}; "
    "percent {\"type\":\"percent\",\"percent\":25}; "
    "ratio {\"type\":\"ratio\",\"left\":2,\"right\":3,\"left_segments\":2,"
    "\"right_segments\":3}; "
    "shape {\"type\":\"shape\",\"shape\":\"rectangle\",\"width\":6,\"height\":4}. "
    "Use the numbers from the tutor reply exactly. Do not explain."
)


async def _second_pass_visual(user_message: str, tutor_text: str) -> Optional[dict]:
    try:
        result = await llm_client.chat_json(
            [
                {"role": "system", "content": _VISUAL_ONLY_PROMPT},
                {
                    "role": "user",
                    "content": (
                        f"Student asked: {user_message}\n"
                        f"Tutor reply:\n{tutor_text[:2000]}"
                    ),
                },
            ],
            model=settings.LLM_MODEL_TUTOR,
            temperature=0.0,
        )
    except Exception:
        return None
    if not isinstance(result, dict) or result.get("type") == "none":
        return None
    return _validate_visual(result)


_FINAL_ANSWER_RE = re.compile(
    r"(?<![A-Za-z0-9_])([A-Za-z])\s*=\s*[-+]?\d+(?:[./]\d+)?(?![A-Za-z0-9_])"
)
_SOLVE_REQUEST_RE = re.compile(r"\b(solve|help me solve|work out|find|calculate|simplif(?:y|e))\b", re.IGNORECASE)
_EXPLICIT_ANSWER_RE = re.compile(
    r"\b(answer|solution|worked example|show me how to do it|just tell me|give me the answer)\b",
    re.IGNORECASE,
)


def _looks_like_full_solution(text: str) -> bool:
    lowered = text.lower()
    step_markers = sum(
        1
        for marker in ("step 1", "step 2", "first,", "then,", "finally,", "check your work")
        if marker in lowered
    )
    has_final = bool(_FINAL_ANSWER_RE.search(text))
    has_check = "check your work" in lowered or "plug" in lowered
    return has_final and (step_markers >= 2 or has_check or lowered.count("\n") >= 4)


def _is_initial_solve_request(user_message: str, history: list[dict]) -> bool:
    if any(entry.get("role") == "assistant" for entry in history[:-1]):
        return False
    if _EXPLICIT_ANSWER_RE.search(user_message):
        return False
    return bool(_SOLVE_REQUEST_RE.search(user_message))


def _guided_fallback(user_message: str) -> str:
    problem = " ".join(user_message.split()).strip()
    if problem:
        return (
            f"Let's work through {problem} together. "
            "What's the first step you think we should take to get the variable by itself?"
        )
    return "What's the first step you think we should take to get the variable by itself?"


def _apply_tutor_guard(user_message: str, history: list[dict], text: str) -> str:
    if _is_initial_solve_request(user_message, history) and _looks_like_full_solution(text):
        return _guided_fallback(user_message)
    return text


def _student_context(db: Session, user_sub: str, topic_id: Optional[str], message: str) -> str:
    parts = []

    topic_name = None
    topic = None
    if topic_id:
        topic = db.query(Topic).filter(Topic.id == topic_id).first()
        topic_name = topic.name if topic else None

    curriculum = build_curriculum_context(db, query_text=message, topic_name=topic_name)
    if curriculum:
        parts.append(f"Curriculum context (use to guide, do not quote verbatim):\n{curriculum}")

    u = db.query(User).filter(User.clerk_id == user_sub).first()
    if u:
        if topic:
            m = (
                db.query(Mastery)
                .filter(Mastery.user_id == u.id, Mastery.topic_id == topic.id)
                .first()
            )
            if m and m.score is not None:
                parts.append(
                    f"The student's current mastery in {topic_name} is "
                    f"{round(m.score * 100)}%. Pitch hints accordingly."
                )
            readiness = readiness_for_topic(db, u.id, topic.id)
            if readiness.get("prerequisites"):
                mastered = [
                    p["name"] for p in readiness["prerequisites"] if p["mastered"]
                ]
                missing = readiness["missing_prerequisites"]
                if mastered:
                    parts.append(
                        f"Prerequisites already mastered for {topic_name}: "
                        f"{', '.join(mastered)}."
                    )
                if missing:
                    missing_text = ", ".join(
                        f"{p['name']} ({round((p['score'] or 0) * 100)}%)"
                        for p in missing
                    )
                    parts.append(
                        f"Prerequisites not yet mastered for {topic_name}: "
                        f"{missing_text}. Consider revisiting those foundations "
                        "before advancing."
                    )
        gaps = (
            db.query(Topic.name, Mastery.score)
            .join(Mastery, Mastery.topic_id == Topic.id)
            .filter(Mastery.user_id == u.id, Mastery.score < 0.6)
            .order_by(Mastery.score.asc())
            .limit(3)
            .all()
        )
        if gaps:
            gap_text = ", ".join(f"{name} ({round((score or 0) * 100)}%)" for name, score in gaps)
            parts.append(f"Current gap areas: {gap_text}.")

    return "\n\n".join(parts)


@router.get("/history", response_model=list[HistoryMessage])
def get_history(
    session_id: Optional[str] = Query(default=None, max_length=80),
    user=Depends(get_current_user),
):
    user_sub = str(user.get("sub") or "anon")
    key = _session_key(user_sub, session_id)
    return _clean_history(session_service.get(key), user_sub)


@router.post("/chat")
@rate_limit(max_requests=30, window_seconds=60)
async def chat(req: ChatReq, request: Request, db: Session = Depends(get_db), user=Depends(get_current_user)):
    user_sub = str(user.get("sub") or "anon")
    key = _session_key(user_sub, req.session_id)
    history = _clean_history(session_service.get(key), user_sub)

    current_image_part = None
    if req.image_key:
        current_image_part = _load_owned_image_part(req.image_key, user_sub)

    user_text = req.message.strip() or "(student uploaded a photo of their handwritten working)"
    user_entry: dict = {"role": "user", "content": user_text}
    if req.image_key:
        user_entry["image_key"] = req.image_key
    history.append(user_entry)

    try:
        context = _student_context(db, user_sub, req.topic_id, req.message)
    except Exception:
        context = ""

    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    if context:
        messages.append({"role": "system", "content": context})
    sliced = history[-10:]
    recent_image_idx = max(
        (i for i, entry in enumerate(sliced) if entry.get("image_key")),
        default=None,
    )
    for idx, entry in enumerate(sliced):
        if entry.get("image_key") and idx == recent_image_idx:
            part = current_image_part
            if part is None:
                part = _try_load_owned_image_part(entry["image_key"], user_sub)
            if part is not None:
                messages.append(
                    {
                        "role": entry["role"],
                        "content": [{"type": "text", "text": entry["content"]}, part],
                    }
                )
                continue
        content_text = entry["content"]
        if entry.get("image_key"):
            content_text = f"{content_text} [photo attached earlier]"
        messages.append({"role": entry["role"], "content": content_text})

    # Persist after context assembly, before streaming, so history is
    # not lost if the client disconnects mid-stream.
    session_service.set(key, history[-10:], ttl=3600)

    async def gen():
        assistant_text = ""
        sent_upto = 0
        in_visual = False
        in_fence = False
        fence_start: Optional[int] = None
        failed = False
        buffer_initial = _is_initial_solve_request(req.message, history)

        async def stream_turn(turn_messages: list[dict]):
            nonlocal assistant_text, sent_upto, in_visual, in_fence, fence_start
            async for token in llm_client.stream_chat(
                turn_messages, model=settings.LLM_MODEL_TUTOR
            ):
                assistant_text += token
                if in_visual or buffer_initial:
                    continue
                while True:
                    search_from = (fence_start + 3) if in_fence and fence_start is not None else sent_upto
                    fence_idx = assistant_text.find("```", search_from)
                    if fence_idx < 0:
                        if not in_fence:
                            # Hold back a tail that could be a split fence.
                            safe_end = len(assistant_text) - 2
                            if safe_end > sent_upto:
                                yield f"data: {json.dumps({'token': assistant_text[sent_upto:safe_end]})}\n\n"
                                sent_upto = safe_end
                        break
                    if not in_fence:
                        remaining = assistant_text[fence_idx:]
                        if len(remaining) < len(VISUAL_MARKER) and VISUAL_MARKER.startswith(remaining):
                            break
                        if remaining.startswith(VISUAL_MARKER):
                            if fence_idx > sent_upto:
                                yield f"data: {json.dumps({'token': assistant_text[sent_upto:fence_idx]})}\n\n"
                            sent_upto = fence_idx
                            in_visual = True
                            break
                        if fence_idx > sent_upto:
                            yield f"data: {json.dumps({'token': assistant_text[sent_upto:fence_idx]})}\n\n"
                            sent_upto = fence_idx
                        fence_start = fence_idx
                        in_fence = True
                        continue
                    # Closing fence of a generic block: drop ASCII drawings.
                    block = assistant_text[fence_start : fence_idx + 3]
                    if not _looks_like_ascii_drawing(block):
                        yield f"data: {json.dumps({'token': block})}\n\n"
                    sent_upto = fence_idx + 3
                    fence_start = None
                    in_fence = False

        try:
            try:
                async for event in stream_turn(messages):
                    yield event
            except Exception:
                # Only retry before any tokens reached the client; a partial
                # reply would otherwise be duplicated in the chat bubble.
                if not current_image_part or sent_upto > 0:
                    raise
                transcript = await _transcribe_image_part(current_image_part)
                if not transcript:
                    raise
                stream_messages = _messages_without_images(messages, transcript)
                assistant_text = ""
                sent_upto = 0
                in_visual = False
                in_fence = False
                fence_start = None
                async for event in stream_turn(stream_messages):
                    yield event
        except Exception:
            failed = True
            assistant_text = (
                "I cannot reach the tutor right now. Please try again in a moment. "
                "Meanwhile, what information do you already have from the problem?"
            )
            yield f"data: {json.dumps({'token': assistant_text})}\n\n"

        visual = None
        if failed:
            clean_text = assistant_text
        else:
            clean_text, visual = _extract_visual(assistant_text)
            clean_text = _remove_fenced_blocks(clean_text, strip_all=False)
            if (
                visual is None
                and (bool(req.image_key) or _VISUAL_REQUEST_RE.search(req.message))
                and clean_text.strip()
            ):
                visual = await _second_pass_visual(req.message, clean_text)
            if visual is not None:
                clean_text = _remove_fenced_blocks(clean_text, strip_all=True)

            if buffer_initial:
                guarded = _apply_tutor_guard(req.message, history, clean_text)
                if guarded != clean_text:
                    clean_text = guarded
                    visual = None
                if clean_text:
                    yield f"data: {json.dumps({'token': clean_text})}\n\n"
                if visual is not None:
                    yield f"data: {json.dumps({'visual': visual})}\n\n"
            else:
                if in_fence and not in_visual:
                    tail = assistant_text[sent_upto:]
                    if tail and not _looks_like_ascii_drawing(tail):
                        yield f"data: {json.dumps({'token': tail})}\n\n"
                    sent_upto = len(assistant_text)
                if not in_visual and sent_upto < len(assistant_text):
                    yield f"data: {json.dumps({'token': assistant_text[sent_upto:]})}\n\n"
                if visual is not None:
                    yield f"data: {json.dumps({'visual': visual})}\n\n"

        if assistant_text:
            stored: dict = {"role": "assistant", "content": clean_text}
            if visual is not None:
                stored["visual"] = visual
            session_service.set(key, (history + [stored])[-10:], ttl=3600)
        yield "data: [DONE]\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream")

class TranscribeResp(BaseModel):
    text: str


@router.post("/transcribe", response_model=TranscribeResp)
@rate_limit(max_requests=20, window_seconds=60)
async def transcribe_audio(
    request: Request,
    file: UploadFile = File(...),
    user=Depends(get_current_user),
):
    data = await file.read()
    if not data:
        raise BadRequestError("No audio received")
    if len(data) > 8 * 1024 * 1024:
        raise BadRequestError("Audio file is too large (8 MB max)")

    content_type = (file.content_type or "audio/webm").split(";")[0].strip().lower()
    allowed = {"audio/webm", "audio/mp4", "audio/mpeg", "audio/wav", "audio/ogg", "audio/mp4a-latm", "audio/x-m4a"}
    if content_type not in allowed:
        # Some browsers report odd types; allow common audio/*.
        if not content_type.startswith("audio/"):
            raise BadRequestError(f"Unsupported audio type: {content_type or 'unknown'}")

    suffix = {
        "audio/mpeg": "mp3",
        "audio/wav": "wav",
        "audio/ogg": "ogg",
        "audio/mp4": "mp4",
        "audio/x-m4a": "m4a",
        "audio/mp4a-latm": "m4a",
    }.get(content_type, "webm")

    import httpx

    if not settings.OPENAI_API_KEY:
        raise BadRequestError("Transcription is not configured on the server")

    headers = {"Authorization": f"Bearer {settings.OPENAI_API_KEY}"}
    base = settings.OPENAI_API_BASE.rstrip("/")
    last_detail = None

    # Try OpenAI-compatible transcription endpoint first.
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=10.0)) as client:
            resp = await client.post(
                f"{base}/audio/transcriptions",
                headers=headers,
                data={"model": settings.LLM_MODEL_TUTOR, "response_format": "json"},
                files={"file": (f"speech.{suffix}", data, content_type)},
            )
            if resp.status_code < 400:
                payload = resp.json()
                text = payload.get("text") if isinstance(payload, dict) else None
                if isinstance(text, str) and text.strip():
                    return TranscribeResp(text=text.strip())
            else:
                last_detail = f"transcriptions {resp.status_code}"
    except Exception:
        last_detail = last_detail or "transcriptions unavailable"

    # Fallback: ask multimodal chat model to transcribe.
    encoded = base64.b64encode(data).decode("ascii")
    # Gemini/OpenAI compat can be picky about format names; try a few common ones.
    format_candidates = []
    for candidate in (suffix, "webm", "mp3", "wav", "ogg"):
        if candidate not in format_candidates:
            format_candidates.append(candidate)

    for fmt in format_candidates:
        messages = [
            {
                "role": "system",
                "content": "Transcribe the student's spoken math question. Return only the transcript text.",
            },
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Transcribe this audio."},
                    {"type": "input_audio", "input_audio": {"data": encoded, "format": fmt}},
                ],
            },
        ]
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=10.0)) as client:
                resp = await client.post(
                    f"{base}/chat/completions",
                    headers={**headers, "Content-Type": "application/json"},
                    json={"model": settings.LLM_MODEL_TUTOR, "messages": messages, "temperature": 0},
                )
                if resp.status_code >= 400:
                    last_detail = f"chat {resp.status_code}"
                    continue
                payload = resp.json()
                text = (((payload.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
                if text:
                    return TranscribeResp(text=text)
        except Exception:
            last_detail = last_detail or "chat transcription failed"
            continue

    raise BadRequestError(f"Could not transcribe audio ({last_detail or 'unknown error'}). Please type your message instead.")
