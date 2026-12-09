#!/usr/bin/env bash
set -e

echo "Starting MySQL service (if not running)..."
sudo service mysql start || sudo systemctl start mysql

echo "Creating and seeding autonomous_warehouse database..."
sudo mysql < "$(dirname "$0")/warehouse.sql"

echo "Verifying tables:"
sudo mysql -e "USE autonomous_warehouse; SHOW TABLES; SELECT id, name, status, battery, home_x, home_y FROM robots;"
echo "Done! MySQL database 'autonomous_warehouse' is ready."

