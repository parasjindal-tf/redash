"""Let queries and dashboards be in several folders, through link tables

Revision ID: 5b3e2c9d7a41
Revises: 1680b055e35b
Create Date: 2026-12-18 10:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "5b3e2c9d7a41"
down_revision = "1680b055e35b"
branch_labels = None
depends_on = None


# (link table, item table, item id column)
LINK_TABLES = (
    ("query_folders", "queries", "query_id"),
    ("dashboard_folders", "dashboards", "dashboard_id"),
)


def upgrade():
    for link_table, item_table, item_column in LINK_TABLES:
        op.create_table(
            link_table,
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column(item_column, sa.Integer(), nullable=True),
            sa.Column("folder_id", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.ForeignKeyConstraint([item_column], ["{}.id".format(item_table)]),
            sa.ForeignKeyConstraint(["folder_id"], ["folders.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(item_column, "folder_id"),
        )
        op.create_index(op.f("ix_{}_folder_id".format(link_table)), link_table, ["folder_id"], unique=False)

        # Items already in a folder keep it.
        op.execute(
            "INSERT INTO {link} ({item}, folder_id, created_at) "
            "SELECT id, folder_id, now() FROM {items} WHERE folder_id IS NOT NULL".format(
                link=link_table, item=item_column, items=item_table
            )
        )

        op.drop_index("ix_{}_folder_id".format(item_table), table_name=item_table)
        op.drop_column(item_table, "folder_id")


def downgrade():
    for link_table, item_table, item_column in LINK_TABLES:
        op.add_column(item_table, sa.Column("folder_id", sa.Integer(), nullable=True))
        op.create_foreign_key(None, item_table, "folders", ["folder_id"], ["id"])
        op.create_index(op.f("ix_{}_folder_id".format(item_table)), item_table, ["folder_id"], unique=False)

        # A column holds only one folder, so each item keeps the lowest of its folder ids.
        op.execute(
            "UPDATE {items} SET folder_id = links.folder_id "
            "FROM (SELECT {item}, min(folder_id) AS folder_id FROM {link} GROUP BY {item}) AS links "
            "WHERE {items}.id = links.{item}".format(link=link_table, item=item_column, items=item_table)
        )

        op.drop_index(op.f("ix_{}_folder_id".format(link_table)), table_name=link_table)
        op.drop_table(link_table)
