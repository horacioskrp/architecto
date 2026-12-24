"""Registre des outils exposés à l'agent, agrégés depuis les features.

Deux familles :
- **serveur** : exécutées dans le backend (génération de contenu, RAG, mémoire) ;
- **client** (`client_tools`) : exécutées par le client Electron sur le dossier de
  projet autorisé. Leur corps appelle `interrupt`, donc le `ToolNode` les exécute
  comme les autres mais le graphe se met en pause et rend la main au client.

`TOOLS` agrège les deux : l'agent les lie toutes (`bind_tools`) et le même `ToolNode`
les orchestre.
"""

from architecto.agent.client_tools import CLIENT_TOOL_NAMES, CLIENT_TOOLS
from architecto.features.adr.tools import generate_adr
from architecto.features.analysis.tools import analyze_dependencies
from architecto.features.architecture.tools import generate_architecture
from architecto.features.database.tools import design_database
from architecto.features.diagrams.tools import generate_diagram
from architecto.features.knowledge.tools import search_knowledge_base
from architecto.features.memory.tools import recall_decisions, save_decision
from architecto.features.security.tools import security_checklist

SERVER_TOOLS = [
    search_knowledge_base,
    generate_diagram,
    generate_adr,
    generate_architecture,
    design_database,
    security_checklist,
    analyze_dependencies,
    save_decision,
    recall_decisions,
]

# Tous les outils liés à l'agent et orchestrés par le `ToolNode`.
TOOLS = [*SERVER_TOOLS, *CLIENT_TOOLS]

__all__ = [
    "CLIENT_TOOLS",
    "CLIENT_TOOL_NAMES",
    "SERVER_TOOLS",
    "TOOLS",
    "analyze_dependencies",
    "design_database",
    "generate_adr",
    "generate_architecture",
    "generate_diagram",
    "recall_decisions",
    "save_decision",
    "search_knowledge_base",
    "security_checklist",
]
