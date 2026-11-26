import os
from pathlib import Path


def _load_dotenv():
    env_path = Path(__file__).resolve().parent.parent.parent / '.env'
    if not env_path.is_file():
        return
    for raw in env_path.read_text(encoding='utf-8').splitlines():
        line = raw.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, value = line.split('=', 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv()

try:
    import pymysql

    if pymysql.version_info < (1, 4, 3):
        pymysql.version_info = (1, 4, 6, 'final', 0)
    pymysql.install_as_MySQLdb()
except ImportError:
    pass
