#!/usr/bin/env bash
# Aplica en orden los .sql de db/migrations que todavia no se hayan ejecutado.
set -euo pipefail
cd "$(dirname "$0")"
DB=tumonet

sudo mysql "$DB" -e "CREATE TABLE IF NOT EXISTS schema_migrations (
  nombre VARCHAR(255) PRIMARY KEY,
  fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"

shopt -s nullglob
for archivo in db/migrations/*.sql; do
  nombre=$(basename "$archivo")
  aplicada=$(sudo mysql -N "$DB" -e "SELECT COUNT(*) FROM schema_migrations WHERE nombre='$nombre'")
  [ "$aplicada" = "0" ] || continue
  echo "Aplicando $nombre"
  sudo mysql "$DB" < "$archivo"
  sudo mysql "$DB" -e "INSERT INTO schema_migrations (nombre) VALUES ('$nombre')"
done
