try:
    import pymysql

    if pymysql.version_info < (1, 4, 3):
        pymysql.version_info = (1, 4, 6, 'final', 0)
    pymysql.install_as_MySQLdb()
except ImportError:
    pass
