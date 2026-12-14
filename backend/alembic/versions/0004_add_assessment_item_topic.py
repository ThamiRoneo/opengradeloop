"""add assessment_items.topic_id

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-14

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        'assessment_items',
        sa.Column('topic_id', postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        'fk_assessment_items_topic_id_topics',
        'assessment_items',
        'topics',
        ['topic_id'],
        ['id'],
    )
    op.create_index('idx_assessment_items_topic', 'assessment_items', ['topic_id'])


def downgrade() -> None:
    op.drop_index('idx_assessment_items_topic', table_name='assessment_items')
    op.drop_constraint('fk_assessment_items_topic_id_topics', 'assessment_items', type_='foreignkey')
    op.drop_column('assessment_items', 'topic_id')
