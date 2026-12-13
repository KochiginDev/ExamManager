from hashlib import sha256

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture
def db():
    with psycopg.connect(autocommit=True) as connection:
        if connection.info.dbname != "exam_test" or connection.info.host != "test-db":
            pytest.fail("Запусти тесты через compose.test.yml в отдельной базе")
        connection.execute("SET search_path TO exam_manager")
        connection.execute("TRUNCATE users, tasks, tags RESTART IDENTITY CASCADE")
        connection.execute("UPDATE algorithm_settings SET sort_algorithm='MERGE', top_n_algorithm='BST'")
        for name, role in [("student", "USER"), ("teacher", "ADMIN"), ("other", "USER")]:
            connection.execute("INSERT INTO users (username, password_hash, role) VALUES (%s, 'test', %s)",
                               (name, role))
            connection.execute("""
                INSERT INTO sessions (token_hash, user_id, expires_at)
                SELECT %s, id, now() + interval '1 hour' FROM users WHERE username = %s
            """, (sha256(name.encode()).hexdigest(), name))
        yield connection


@pytest.fixture
def client(db):
    with TestClient(app) as client:
        client.cookies.set("JSESSIONID", "student")
        yield client


@pytest.fixture
def admin(client):
    client.cookies.set("JSESSIONID", "teacher")
    return client
