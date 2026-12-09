USE autonomous_warehouse;

-- 1. Users (SHA-256 hashed passwords: admin -> admin123, operator -> op123)
INSERT IGNORE INTO users (username, password_hash, role) VALUES
  ('admin', SHA2('admin123', 256), 'admin'),
  ('operator', SHA2('op123', 256), 'operator');

-- 2. Settings (default 4 drop points)
INSERT IGNORE INTO settings (id, drop_point_count) VALUES (1, 4);

-- 3. 10 Robots (R1..R10) at Home Bases H1..H10 (row 14)
INSERT IGNORE INTO robots (id, name, status, battery, position_x, position_y, home_x, home_y) VALUES
  (1, 'R1', 'free', 100, 2, 14, 2, 14),
  (2, 'R2', 'free', 100, 4, 14, 4, 14),
  (3, 'R3', 'free', 100, 6, 14, 6, 14),
  (4, 'R4', 'free', 100, 8, 14, 8, 14),
  (5, 'R5', 'free', 100, 10, 14, 10, 14),
  (6, 'R6', 'free', 100, 13, 14, 13, 14),
  (7, 'R7', 'free', 100, 15, 14, 15, 14),
  (8, 'R8', 'free', 100, 17, 14, 17, 14),
  (9, 'R9', 'free', 100, 19, 14, 19, 14),
  (10, 'R10', 'free', 100, 21, 14, 21, 14);

-- 4. 12 Packages (Box-01..Box-12) above and below shelves
INSERT IGNORE INTO packages (id, name, location_x, location_y, destination_x, destination_y, assigned_robot_id) VALUES
  (1, 'Box-01', 4, 3, NULL, NULL, NULL),
  (2, 'Box-02', 8, 3, NULL, NULL, NULL),
  (3, 'Box-03', 4, 6, NULL, NULL, NULL),
  (4, 'Box-04', 8, 6, NULL, NULL, NULL),
  (5, 'Box-05', 6, 8, NULL, NULL, NULL),
  (6, 'Box-06', 7, 11, NULL, NULL, NULL),
  (7, 'Box-07', 15, 3, NULL, NULL, NULL),
  (8, 'Box-08', 19, 3, NULL, NULL, NULL),
  (9, 'Box-09', 15, 6, NULL, NULL, NULL),
  (10, 'Box-10', 19, 6, NULL, NULL, NULL),
  (11, 'Box-11', 16, 8, NULL, NULL, NULL),
  (12, 'Box-12', 17, 11, NULL, NULL, NULL);

-- 5. Initial Activity Log
INSERT INTO activity_log (robot_id, message) VALUES
  (NULL, 'Database seeded with 10 robots, 12 packages, and 24x16 map.');

