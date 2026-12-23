"""Add folders for queries and dashboards, and make non-admin groups read only

A query or dashboard can be in several folders, through the query_folders and dashboard_folders link tables.

Revision ID: 9e4a7c2d1f63
Revises: db0aca1ebd32
Create Date: 2026-12-18 12:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "9e4a7c2d1f63"
down_revision = "db0aca1ebd32"
branch_labels = None
depends_on = None


READ_ONLY_PERMISSIONS = ["view_query", "execute_query", "list_dashboards"]

# Group.DEFAULT_PERMISSIONS before this migration.
UPSTREAM_DEFAULT_PERMISSIONS = [
    "create_dashboard",
    "create_query",
    "edit_dashboard",
    "edit_query",
    "view_query",
    "view_source",
    "execute_query",
    "list_users",
    "schedule_query",
    "list_dashboards",
    "list_alerts",
    "list_data_sources",
]


def set_non_admin_group_permissions(permissions):
    op.execute(
        sa.text("UPDATE groups SET permissions = :permissions WHERE NOT ('admin' = ANY(permissions))").bindparams(
            sa.bindparam("permissions", value=permissions, type_=sa.ARRAY(sa.String(255)))
        )
    )


# (link table, item table, item id column)
LINK_TABLES = (
    ("query_folders", "queries", "query_id"),
    ("dashboard_folders", "dashboards", "dashboard_id"),
)


def upgrade():
    op.create_table(
        "folders",
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("org_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("path", sa.String(length=1024), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"]),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "folders_org_id_path",
        "folders",
        ["org_id", "path"],
        postgresql_ops={"path": "text_pattern_ops"},
    )

    op.create_table(
        "folder_groups",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("folder_id", sa.Integer(), nullable=False),
        sa.Column("group_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["folder_id"], ["folders.id"]),
        sa.ForeignKeyConstraint(["group_id"], ["groups.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("folder_id", "group_id"),
    )

    for link_table, item_table, item_column in LINK_TABLES:
        op.create_table(
            link_table,
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column(item_column, sa.Integer(), nullable=False),
            sa.Column("folder_id", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint([item_column], ["{}.id".format(item_table)]),
            sa.ForeignKeyConstraint(["folder_id"], ["folders.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(item_column, "folder_id"),
        )
        op.create_index(op.f("ix_{}_folder_id".format(link_table)), link_table, ["folder_id"], unique=False)

    # Only admins create and change content; everyone else (the default group) gets read-only access.
    set_non_admin_group_permissions(READ_ONLY_PERMISSIONS)


def downgrade():
    set_non_admin_group_permissions(UPSTREAM_DEFAULT_PERMISSIONS)

    for link_table, _, _ in reversed(LINK_TABLES):
        op.drop_index(op.f("ix_{}_folder_id".format(link_table)), table_name=link_table)
        op.drop_table(link_table)

    op.drop_table("folder_groups")
    op.drop_index("folders_org_id_path", table_name="folders")
    op.drop_table("folders")
