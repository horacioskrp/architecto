"""Initialise / met à jour la base via Alembic.

Usage : uv run python scripts/init_db.py   (équivaut à `alembic upgrade head`)

Le schéma est désormais versionné par Alembic (dossier `alembic/`). Ce script
reste un raccourci : il applique toutes les migrations jusqu'à `head`, extension
pgvector incluse (migration baseline). Pour créer une nouvelle migration :

    uv run alembic revision --autogenerate -m "mon changement"
    uv run alembic upgrade head
"""

from pathlib import Path

from alembic.config import Config

from alembic import command

BACKEND_ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    # Chemins absolus : le script peut être lancé depuis n'importe quel CWD.
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    command.upgrade(cfg, "head")
    print("Base à jour (alembic upgrade head).")


if __name__ == "__main__":
    main()
