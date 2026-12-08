-- Clear existing labour data and insert fresh profiles with real 10-digit phone numbers
-- 8 locations x 6 workers each = 48 workers (minimum 5 per location)
-- No photos, no masked numbers

DELETE FROM labour;

INSERT INTO labour (name, category, trade, location, experience, rating, contact, is_demo, profile_photo, completed_jobs, availability, description, verification_status) VALUES
-- === GUNTUR (6 workers) ===
('Ramesh Kumar', 'Mason', 'Mason', 'Guntur', 8, 4.7, '9123456780', true, NULL, 47, 'Available', 'Experienced mason specializing in residential brick and block work. Precise plastering and clean finishes.', 'sample'),
('Venkatesh Rao', 'Carpenter', 'Carpenter', 'Guntur', 7, 4.3, '9123456781', true, NULL, 34, 'Available', 'Carpenter specializing in doors, windows, and modular furniture. Clean joinery work.', 'sample'),
('Lakshmi Narayana', 'Electrician', 'Electrician', 'Guntur', 10, 4.6, '9123456782', true, NULL, 55, 'Available', 'Licensed electrician for residential wiring, switchboards, and lighting installation.', 'sample'),
('Sai Krishna', 'Plumber', 'Plumber', 'Guntur', 5, 4.0, '9123456783', true, NULL, 20, 'Busy', 'Plumber experienced in PVC and CPVC piping for kitchens and bathrooms.', 'sample'),
('Pavan Reddy', 'Painter', 'Painter', 'Guntur', 6, 4.1, '9123456784', true, NULL, 28, 'Available', 'Painter specializing in interior emulsion and exterior texture finishes.', 'sample'),
('Gopal Reddy', 'Tile Worker', 'Tile Worker', 'Guntur', 9, 4.4, '9123456785', true, NULL, 41, 'Available', 'Tile worker for floor and wall tiling. Precision cutting and grouting.', 'sample'),

-- === VIJAYAWADA (6 workers) ===
('Suresh Babu', 'Mason', 'Mason', 'Vijayawada', 12, 4.5, '9234567890', true, NULL, 63, 'Available', 'Master mason with expertise in stone masonry and structural walls. Works well with complex layouts.', 'sample'),
('Anil Kumar', 'Carpenter', 'Carpenter', 'Vijayawada', 10, 4.6, '9234567891', true, NULL, 51, 'Available', 'Expert carpenter with 10 years in wooden staircases, wardrobes, and custom furniture.', 'sample'),
('Naga Raju', 'Electrician', 'Electrician', 'Vijayawada', 6, 4.2, '9234567892', true, NULL, 29, 'Busy', 'Electrician experienced in home automation and smart wiring setups.', 'sample'),
('Mahesh Babu', 'Plumber', 'Plumber', 'Vijayawada', 9, 4.3, '9234567893', true, NULL, 41, 'Available', 'Plumber for residential water supply, drainage, and bathroom fittings.', 'sample'),
('Deepak Reddy', 'Painter', 'Painter', 'Vijayawada', 7, 4.1, '9234567894', true, NULL, 33, 'Available', 'Painter specializing in interior emulsion and exterior texture finishes.', 'sample'),
('Ravi Teja', 'Welder', 'Welder', 'Vijayawada', 8, 4.2, '9234567895', true, NULL, 36, 'Available', 'Welder for structural steel, grills, gates, and railings. Clean welds.', 'sample'),

-- === AMARAVATI (6 workers) ===
('Chandra Sekhar', 'Mason', 'Mason', 'Amaravati', 6, 4.0, '9345678901', true, NULL, 24, 'Available', 'Skilled mason for residential projects. Good at foundation and wall construction.', 'sample'),
('Murthy Naidu', 'Carpenter', 'Carpenter', 'Amaravati', 8, 4.3, '9345678902', true, NULL, 37, 'Available', 'Carpenter experienced in interior woodwork and modular kitchen installations.', 'sample'),
('Phani Kumar', 'Electrician', 'Electrician', 'Amaravati', 5, 3.9, '9345678903', true, NULL, 19, 'Available', 'Electrician for residential wiring and switchboard installation.', 'sample'),
('Jagadeesh', 'Plumber', 'Plumber', 'Amaravati', 7, 4.1, '9345678904', true, NULL, 31, 'Available', 'Plumber for residential water supply and drainage systems.', 'sample'),
('Subbarao', 'Painter', 'Painter', 'Amaravati', 4, 3.8, '9345678905', true, NULL, 15, 'Available', 'Painter for residential interiors. Good at putty and primer work.', 'sample'),
('Naveen Kumar', 'General Construction Worker', 'General Construction Worker', 'Amaravati', 3, 3.5, '9345678906', true, NULL, 12, 'Available', 'General construction helper for site preparation, material handling, and basic masonry.', 'sample'),

-- === TENALI (6 workers) ===
('Koteswara Rao', 'Mason', 'Mason', 'Tenali', 11, 4.6, '9456789012', true, NULL, 52, 'Available', 'Senior mason handling complex structural walls and foundation work.', 'sample'),
('Ramana Reddy', 'Carpenter', 'Carpenter', 'Tenali', 5, 3.9, '9456789013', true, NULL, 18, 'Available', 'Carpenter focused on doors, windows, and furniture repair work.', 'sample'),
('Srinivasa Rao', 'Electrician', 'Electrician', 'Tenali', 8, 4.4, '9456789014', true, NULL, 38, 'Available', 'Electrical specialist for residential complexes. Handles earthing and panel boards.', 'sample'),
('Prasad Naidu', 'Plumber', 'Plumber', 'Tenali', 6, 4.0, '9456789015', true, NULL, 25, 'Busy', 'Plumber for bathroom and kitchen fittings. Experienced in drainage layouts.', 'sample'),
('Anjaneyulu', 'Painter', 'Painter', 'Tenali', 9, 4.5, '9456789016', true, NULL, 44, 'Available', 'Painter with expertise in waterproofing and decorative wall textures.', 'sample'),
('Bala Krishna', 'Tile Worker', 'Tile Worker', 'Tenali', 7, 4.1, '9456789017', true, NULL, 30, 'Available', 'Tile setter experienced in vitrified and ceramic tile installation.', 'sample'),

-- === HYDERABAD (6 workers) ===
('Imran Khan', 'Welder', 'Welder', 'Hyderabad', 9, 4.4, '9567890123', true, NULL, 40, 'Available', 'Welder for structural steel, grills, gates, and railings. Clean welds.', 'sample'),
('Manoj Reddy', 'Carpenter', 'Carpenter', 'Hyderabad', 4, 3.9, '9567890124', true, NULL, 18, 'Available', 'Young carpenter focused on interior woodwork and modular kitchen installations.', 'sample'),
('Mahesh Yadav', 'Plumber', 'Plumber', 'Hyderabad', 9, 4.3, '9567890125', true, NULL, 41, 'Available', 'Plumber for residential water supply, drainage, and bathroom fittings.', 'sample'),
('Kiran Reddy', 'Tile Worker', 'Tile Worker', 'Hyderabad', 11, 4.6, '9567890126', true, NULL, 52, 'Available', 'Tile worker for floor and wall tiling. Precision cutting and grouting.', 'sample'),
('Rajesh Sharma', 'Electrician', 'Electrician', 'Hyderabad', 10, 4.7, '9567890127', true, NULL, 55, 'Available', 'Licensed electrician for residential wiring, switchboards, and lighting installation.', 'sample'),
('Faisal Ahmed', 'Welder', 'Welder', 'Hyderabad', 5, 3.9, '9567890128', true, NULL, 19, 'Available', 'Welder specializing in residential window grills and safety doors.', 'sample'),

-- === VISAKHAPATNAM (6 workers) ===
('Appa Rao', 'Mason', 'Mason', 'Visakhapatnam', 10, 4.5, '9678901234', true, NULL, 48, 'Available', 'Experienced mason for coastal area construction. Salt-resistant plastering specialist.', 'sample'),
('Surya Narayana', 'Carpenter', 'Carpenter', 'Visakhapatnam', 7, 4.2, '9678901235', true, NULL, 32, 'Available', 'Carpenter for marine-grade woodwork and coastal weather-resistant furniture.', 'sample'),
('Vamsi Krishna', 'Electrician', 'Electrician', 'Visakhapatnam', 6, 4.0, '9678901236', true, NULL, 24, 'Busy', 'Electrician for residential and small commercial wiring projects.', 'sample'),
('Ganesh Naidu', 'Plumber', 'Plumber', 'Visakhapatnam', 8, 4.2, '9678901237', true, NULL, 35, 'Available', 'Plumber experienced in high-rise plumbing and pressure systems.', 'sample'),
('Hari Prasad', 'Painter', 'Painter', 'Visakhapatnam', 5, 3.8, '9678901238', true, NULL, 17, 'Available', 'Painter specializing in weather-resistant exterior coatings for coastal homes.', 'sample'),
('Satish Kumar', 'Roofing Worker', 'Roofing Worker', 'Visakhapatnam', 7, 4.1, '9678901239', true, NULL, 31, 'Available', 'Roofing specialist for slab casting, waterproofing, and terrace finishing.', 'sample'),

-- === BENGALURU (6 workers) ===
('Kiran Desai', 'Plumber', 'Plumber', 'Bengaluru', 5, 4.0, '9789012345', true, NULL, 20, 'Available', 'Plumber experienced in PVC and CPVC piping for kitchens and bathrooms.', 'sample'),
('Arjun Mehta', 'Carpenter', 'Carpenter', 'Bengaluru', 7, 4.3, '9789012346', true, NULL, 34, 'Available', 'Carpenter specializing in modular furniture and office interior woodwork.', 'sample'),
('Sunil Gupta', 'Electrician', 'Electrician', 'Bengaluru', 8, 4.4, '9789012347', true, NULL, 38, 'Available', 'Electrical specialist for residential complexes. Handles earthing and panel boards.', 'sample'),
('Anand Krishnan', 'Interior Worker', 'Interior Worker', 'Bengaluru', 8, 4.5, '9789012348', true, NULL, 36, 'Available', 'Interior finishing worker for false ceilings, partitions, and drywall installation.', 'sample'),
('Naresh Pillai', 'Tile Worker', 'Tile Worker', 'Bengaluru', 6, 4.0, '9789012349', true, NULL, 25, 'Available', 'Tile setter experienced in vitrified and ceramic tile installation for modern interiors.', 'sample'),
('Vijay Kumar', 'POP/Ceiling Worker', 'POP/Ceiling Worker', 'Bengaluru', 5, 3.9, '9789012350', true, NULL, 21, 'Available', 'POP and false ceiling specialist for modern interior designs.', 'sample'),

-- === CHENNAI (6 workers) ===
('Prakash Rao', 'Plumber', 'Plumber', 'Chennai', 11, 4.8, '9890123456', true, NULL, 58, 'Busy', 'Senior plumber handling complex drainage systems and overhead tanks.', 'sample'),
('Harish Pandey', 'Painter', 'Painter', 'Chennai', 9, 4.5, '9890123457', true, NULL, 44, 'Available', 'Painter with expertise in waterproofing and decorative wall textures for humid climates.', 'sample'),
('Gopal Das', 'Tile Worker', 'Tile Worker', 'Chennai', 8, 4.2, '9890123458', true, NULL, 37, 'Busy', 'Tile worker for bathrooms and kitchens. Good at mosaic and marble laying.', 'sample'),
('Sandeep Kumar', 'Painter', 'Painter', 'Chennai', 4, 3.8, '9890123459', true, NULL, 15, 'Available', 'Painter for residential interiors. Good at putty and primer work.', 'sample'),
('Ganesh Patil', 'General Construction Worker', 'General Construction Worker', 'Chennai', 6, 4.0, '9890123460', true, NULL, 28, 'Available', 'Construction worker experienced in excavation, concreting, and site cleanup.', 'sample'),
('Venkat Rao', 'Roofing Worker', 'Roofing Worker', 'Chennai', 7, 4.1, '9890123461', true, NULL, 31, 'Available', 'Roofing specialist for slab casting, waterproofing, and terrace finishing.', 'sample');
