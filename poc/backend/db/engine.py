# db/engine.py
import os
from sqlalchemy import create_engine


def get_engine():
    url = os.environ["DATABASE_URL"]
    # works for psycopg3 URLs like postgresql://...
    return create_engine(url, pool_pre_ping=True)