"""Outils fichier « côté client » : exécutés par le client Electron, jamais serveur.

Le corps de chaque outil appelle `interrupt(...)` : LangGraph met le graphe en pause
(état persisté par le checkpointer) et rend la main au client, qui exécute l'opération
dans le dossier **autorisé par l'utilisateur** (lecture auto / écriture approuvée via
diff), puis reprend via `Command(resume=<résultat>)`. La valeur de reprise (chaîne)
devient le contenu du `ToolMessage` lu par l'agent.

Rien ici ne touche au disque : le serveur (Docker) ne peut pas atteindre la machine de
l'utilisateur. La confination au dossier autorisé est garantie côté client (main
process Electron, voir `frontend/src/main/desktop/workspace.ts`).
"""

from langchain_core.tools import tool
from langgraph.types import interrupt


def _request(op: str, args: dict) -> str:
    """Suspend le graphe et renvoie le résultat (chaîne) fourni par le client."""
    result = interrupt({"type": "fs", "op": op, "args": args})
    return result if isinstance(result, str) else str(result)


@tool
def list_dir(path: str = "") -> str:
    """Liste le contenu d'un dossier du projet.

    `path` est relatif à la racine du dossier autorisé ("" = racine). Renvoie les
    fichiers et sous-dossiers (les dossiers sensibles comme .git/node_modules sont
    masqués par le client).
    """
    return _request("list", {"path": path})


@tool
def read_file(path: str) -> str:
    """Lit un fichier texte du projet (chemin relatif à la racine du dossier autorisé)."""
    return _request("read", {"path": path})


@tool
def write_file(path: str, content: str) -> str:
    """Crée ou écrase un fichier du projet avec `content` (contenu complet).

    `path` est relatif à la racine. L'utilisateur **approuve chaque écriture** (aperçu
    des différences) avant qu'elle soit appliquée.
    """
    return _request("write", {"path": path, "content": content})


@tool
def edit_file(path: str, old: str, new: str, replace_all: bool = False) -> str:
    """Remplace `old` par `new` dans un fichier existant (approbation utilisateur).

    `old` doit apparaître **une seule fois** dans le fichier, sauf si
    `replace_all=True`. Préférer `edit_file` à `write_file` pour une modification
    ciblée. Toujours `read_file` avant d'éditer.
    """
    return _request("edit", {"path": path, "old": old, "new": new, "replaceAll": replace_all})


@tool
def delete_file(path: str) -> str:
    """Supprime un fichier du projet (approbation utilisateur)."""
    return _request("delete", {"path": path})


# Outils déclarés à l'agent mais exécutés par le client. Le `ToolNode` les exécute
# comme les autres : leur corps appelle `interrupt`, ce qui suspend le graphe.
CLIENT_TOOLS = [list_dir, read_file, write_file, edit_file, delete_file]
CLIENT_TOOL_NAMES = frozenset(t.name for t in CLIENT_TOOLS)

__all__ = [
    "CLIENT_TOOLS",
    "CLIENT_TOOL_NAMES",
    "delete_file",
    "edit_file",
    "list_dir",
    "read_file",
    "write_file",
]
