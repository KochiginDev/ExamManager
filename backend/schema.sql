-- PostgreSQL. Выполнить один раз в новой базе.
BEGIN;
CREATE SCHEMA exam_manager;
SET LOCAL search_path TO exam_manager;

-- Пользователи сайта
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
    display_name TEXT,
    email TEXT,
    blocked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Входы с разных устройств
CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

-- Задачи для подготовки
CREATE TABLE tasks (
    id SERIAL PRIMARY KEY,
    created_by INT NOT NULL REFERENCES users(id),
    name VARCHAR(255) NOT NULL,
    description VARCHAR(5000) NOT NULL DEFAULT '',
    priority INT NOT NULL CHECK (priority BETWEEN 0 AND 10),
    status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'started', 'completed')),
    deadline TIMESTAMPTZ,
    estimated_duration_minutes INT CHECK (estimated_duration_minutes > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Участники задачи и их права
CREATE TABLE task_members (
    task_id INT REFERENCES tasks(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
    PRIMARY KEY (task_id, user_id)
);

-- У задачи может быть только один владелец.
CREATE UNIQUE INDEX one_owner_per_task ON task_members(task_id) WHERE role = 'owner';

-- Например, (2, 1) означает, что сначала выполняют задачу 1, потом 2.
CREATE TABLE task_dependencies (
    task_id INT REFERENCES tasks(id) ON DELETE CASCADE,
    dependency_task_id INT REFERENCES tasks(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, dependency_task_id),
    CHECK (task_id <> dependency_task_id)
);

-- У общего тега нет владельца.
CREATE TABLE tags (
    id SERIAL PRIMARY KEY,
    owner_user_id INT REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(50) NOT NULL
);

-- У одного человека «Теория» и «теория» считаются одним тегом.
CREATE UNIQUE INDEX tags_owner_name_idx ON tags(owner_user_id, LOWER(name));

-- Какие теги выбраны для задачи
CREATE TABLE task_tags (
    task_id INT REFERENCES tasks(id) ON DELETE CASCADE,
    tag_id INT REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, tag_id)
);

-- Экзамены
CREATE TABLE exams (
    id SERIAL PRIMARY KEY,
    owner_user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    exam_date DATE NOT NULL
);

-- Какие задачи относятся к экзамену
CREATE TABLE exam_tasks (
    exam_id INT REFERENCES exams(id) ON DELETE CASCADE,
    task_id INT REFERENCES tasks(id) ON DELETE CASCADE,
    PRIMARY KEY (exam_id, task_id)
);

-- Одна строка настроек для всего сайта
CREATE TABLE algorithm_settings (
    id INT PRIMARY KEY CHECK (id = 1),
    sort_algorithm TEXT NOT NULL,
    top_n_algorithm TEXT NOT NULL
);

INSERT INTO algorithm_settings (id, sort_algorithm, top_n_algorithm)
VALUES (1, 'MERGE', 'BST');
COMMIT;
