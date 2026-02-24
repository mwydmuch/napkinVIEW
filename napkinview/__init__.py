from .napkinview import main
from .ui import serveui

__version__ = "0.1.0"
__all__ = ["main", "serveui", "generate_table_from_loaded"]


def generate_table_from_loaded(*args, **kwargs):
    from .tablegen import generate_table_from_loaded as _generate_table_from_loaded

    return _generate_table_from_loaded(*args, **kwargs)
