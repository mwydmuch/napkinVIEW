from .napkinview import main, serve

__version__ = "0.1.0"
__all__ = ["main", "serve", "generate_table_from_loaded"]


def generate_table_from_loaded(*args, **kwargs):
    from .table_codegen import generate_table_from_loaded as _generate_table_from_loaded

    return _generate_table_from_loaded(*args, **kwargs)
