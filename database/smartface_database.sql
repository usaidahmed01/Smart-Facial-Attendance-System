\set ON_ERROR_STOP on

-- Run using:
-- psql -U postgres -f database/smartface_database.sql
--
-- This file creates only the PostgreSQL database.
-- SmartFace SQLAlchemy models create all application tables on backend startup.

SELECT
    'CREATE DATABASE smartface_db'
WHERE NOT EXISTS (
    SELECT
    FROM pg_database
    WHERE datname = 'smartface_db'
)\gexec

\connect smartface_db

SELECT
    current_database() AS database_name,
    'SmartFace database is ready. Start FastAPI to create tables.' AS message;
