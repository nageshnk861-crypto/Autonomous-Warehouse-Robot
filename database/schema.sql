-- Autonomous Warehouse Robot Simulation & Management System
-- MySQL Database Schema (Reference for Backend & Placement Report)

CREATE DATABASE IF NOT EXISTS autonomous_warehouse;
USE autonomous_warehouse;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'operator') NOT NULL DEFAULT 'operator'
);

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

CREATE TABLE IF NOT EXISTS map_cells (
  id INT AUTO_INCREMENT PRIMARY KEY,
  x INT NOT NULL,
  y INT NOT NULL,
  cell_type ENUM('floor', 'wall', 'shelf', 'drop', 'charging') NOT NULL DEFAULT 'floor',
  UNIQUE KEY uniq_cell (x, y)
);

CREATE TABLE IF NOT EXISTS settings (
  id INT PRIMARY KEY DEFAULT 1,
  drop_point_count INT NOT NULL DEFAULT 4
);

CREATE TABLE IF NOT EXISTS activity_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  robot_id INT NULL,
  message VARCHAR(255) NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

