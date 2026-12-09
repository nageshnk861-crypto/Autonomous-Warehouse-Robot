-- =====================================================================
-- Autonomous Warehouse Robot Simulation & Management System
-- Complete Single-File MySQL Database Script (Schema + Initial Seed)
-- Run with: sudo mysql < database/warehouse.sql
-- =====================================================================

CREATE DATABASE IF NOT EXISTS autonomous_warehouse;
USE autonomous_warehouse;

-- 1. Users Table (Admin & Operator)
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'operator') NOT NULL DEFAULT 'operator'
);

-- 2. Robots Table (10 Robots: R1..R10)
CREATE TABLE IF NOT EXISTS robots (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(20) UNIQUE NOT NULL,
  status ENUM('free', 'busy', 'charging') NOT NULL DEFAULT 'free',
  battery FLOAT NOT NULL DEFAULT 100.0,
  position_x INT NOT NULL,
  position_y INT NOT NULL,
  home_x INT NOT NULL,
  home_y INT NOT NULL
);

-- 3. Packages Table (12 Boxes: Box-01..Box-12)
CREATE TABLE IF NOT EXISTS packages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  location_x INT NOT NULL,
  location_y INT NOT NULL,
  destination_x INT NULL,
  destination_y INT NULL,
  assigned_robot_id INT NULL,
  FOREIGN KEY (assigned_robot_id) REFERENCES robots(id) ON DELETE SET NULL
);

-- 4. Tasks Table (Order Queue & History)
CREATE TABLE IF NOT EXISTS tasks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  package_id INT NOT NULL,
  robot_id INT NOT NULL,
  drop_point VARCHAR(10) NOT NULL,
  status ENUM('pending', 'running', 'done') NOT NULL DEFAULT 'pending',
  queue_order INT NOT NULL DEFAULT 1,
  start_delay FLOAT NOT NULL DEFAULT 0,
  created_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  completed_time DATETIME NULL,
  FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE CASCADE,
  FOREIGN KEY (robot_id) REFERENCES robots(id) ON DELETE CASCADE
);

-- 5. Map Cells Table (24x16 Grid)
CREATE TABLE IF NOT EXISTS map_cells (
  id INT AUTO_INCREMENT PRIMARY KEY,
  x INT NOT NULL,
  y INT NOT NULL,
  cell_type ENUM('floor', 'wall', 'shelf', 'drop', 'charging') NOT NULL DEFAULT 'floor',
  UNIQUE KEY uniq_cell (x, y)
);

-- 6. Settings Table (Dynamic Drop Point Count: 1..8)
CREATE TABLE IF NOT EXISTS settings (
  id INT PRIMARY KEY DEFAULT 1,
  drop_point_count INT NOT NULL DEFAULT 4
);

-- 7. Activity Log Table (Admin Audit Trail)
CREATE TABLE IF NOT EXISTS activity_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  robot_id INT NULL,
  message VARCHAR(255) NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- =====================================================================
-- SEED DATA
-- =====================================================================

-- Default Users (admin / admin123, operator / op123)
INSERT IGNORE INTO users (username, password_hash, role) VALUES
  ('admin', SHA2('admin123', 256), 'admin'),
  ('operator', SHA2('op123', 256), 'operator');

-- Default Settings
INSERT IGNORE INTO settings (id, drop_point_count) VALUES (1, 4);

-- 10 Robots at Home Bases H1..H10 (Bottom Row z=14)
INSERT IGNORE INTO robots (id, name, status, battery, position_x, position_y, home_x, home_y) VALUES
  (1,  'R1',  'free', 100,  2, 14,  2, 14),
  (2,  'R2',  'free', 100,  4, 14,  4, 14),
  (3,  'R3',  'free', 100,  6, 14,  6, 14),
  (4,  'R4',  'free', 100,  8, 14,  8, 14),
  (5,  'R5',  'free', 100, 10, 14, 10, 14),
  (6,  'R6',  'free', 100, 13, 14, 13, 14),
  (7,  'R7',  'free', 100, 15, 14, 15, 14),
  (8,  'R8',  'free', 100, 17, 14, 17, 14),
  (9,  'R9',  'free', 100, 19, 14, 19, 14),
  (10, 'R10', 'free', 100, 21, 14, 21, 14);

-- 12 Packages Above & Below Shelves
INSERT IGNORE INTO packages (id, name, location_x, location_y, destination_x, destination_y, assigned_robot_id) VALUES
  (1,  'Box-01',  4,  3, NULL, NULL, NULL),
  (2,  'Box-02',  8,  3, NULL, NULL, NULL),
  (3,  'Box-03',  4,  6, NULL, NULL, NULL),
  (4,  'Box-04',  8,  6, NULL, NULL, NULL),
  (5,  'Box-05',  6,  8, NULL, NULL, NULL),
  (6,  'Box-06',  7, 11, NULL, NULL, NULL),
  (7,  'Box-07', 15,  3, NULL, NULL, NULL),
  (8,  'Box-08', 19,  3, NULL, NULL, NULL),
  (9,  'Box-09', 15,  6, NULL, NULL, NULL),
  (10, 'Box-10', 19,  6, NULL, NULL, NULL),
  (11, 'Box-11', 16,  8, NULL, NULL, NULL),
  (12, 'Box-12', 17, 11, NULL, NULL, NULL);

-- Initial Log Entry
INSERT INTO activity_log (robot_id, message) VALUES
  (NULL, 'Database created and seeded with 10 robots and 12 packages.');

