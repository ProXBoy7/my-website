const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'cop.db');

let db = null;

async function getDb() {
  if (db) return db;
  const SQL = await initSqlJs();
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }
  return db;
}

function saveDb() {
  if (!db) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
}

async function initializeDatabase() {
  const database = await getDb();

  // ═══ CORE TABLES ═══

  database.run(`
    CREATE TABLE IF NOT EXISTS countries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      bloc TEXT,
      pin TEXT NOT NULL,
      role TEXT DEFAULT 'delegate',
      system_role TEXT DEFAULT 'delegate',
      committee TEXT,
      assigned_committee TEXT,
      is_bloc_leader INTEGER DEFAULT 0,
      flag_emoji TEXT DEFAULT '🏳️',
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  // Migration: Add full_name and assigned_country if they don't exist
  try {
    database.run("ALTER TABLE countries ADD COLUMN full_name TEXT");
  } catch (err) { /* column exists */ }
  try {
    database.run("ALTER TABLE countries ADD COLUMN assigned_country TEXT");
  } catch (err) { /* column exists */ }
  try {
    database.run("ALTER TABLE countries ADD COLUMN generated_pin TEXT");
  } catch (err) { /* column exists */ }
  try {
    database.run("ALTER TABLE countries ADD COLUMN table_number TEXT");
  } catch (err) { /* column exists */ }

  database.run(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      label TEXT NOT NULL,
      permissions TEXT NOT NULL
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS speakers_list (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      country_id INTEGER NOT NULL,
      committee_id TEXT NOT NULL DEFAULT 'General',
      topic TEXT DEFAULT 'General Debate',
      position INTEGER NOT NULL,
      status TEXT DEFAULT 'waiting',
      added_by INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (country_id) REFERENCES countries(id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER NOT NULL,
      committee TEXT NOT NULL,
      content TEXT NOT NULL,
      is_private INTEGER DEFAULT 0,
      recipient_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (sender_id) REFERENCES countries(id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS resolutions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      author_id INTEGER NOT NULL,
      committee_id TEXT NOT NULL,
      status TEXT DEFAULT 'draft',
      version INTEGER DEFAULT 1,
      voting_open INTEGER DEFAULT 0,
      tags TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (author_id) REFERENCES countries(id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS sponsors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resolution_id INTEGER NOT NULL,
      country_id INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (resolution_id) REFERENCES resolutions(id),
      FOREIGN KEY (country_id) REFERENCES countries(id),
      UNIQUE(resolution_id, country_id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resolution_id INTEGER NOT NULL,
      country_id INTEGER NOT NULL,
      vote TEXT NOT NULL,
      objection_reason TEXT,
      objection_category TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (resolution_id) REFERENCES resolutions(id),
      FOREIGN KEY (country_id) REFERENCES countries(id),
      UNIQUE(resolution_id, country_id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS awards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      committee TEXT,
      winner_country_id INTEGER,
      winner_name TEXT,
      notes TEXT,
      certificate_url TEXT,
      announced INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (winner_country_id) REFERENCES countries(id)
    )
  `);

  try {
    database.run("ALTER TABLE awards ADD COLUMN committee TEXT");
  } catch (err) { /* column exists */ }

  database.run(`
    CREATE TABLE IF NOT EXISTS roadmap_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      category TEXT,
      resolution_id INTEGER,
      published INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (resolution_id) REFERENCES resolutions(id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS amendments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resolution_id INTEGER NOT NULL,
      country_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      line_number INTEGER NOT NULL,
      original_text TEXT DEFAULT '',
      proposed_text TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      reviewed_by INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (resolution_id) REFERENCES resolutions(id),
      FOREIGN KEY (country_id) REFERENCES countries(id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS paragraph_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resolution_id INTEGER NOT NULL,
      paragraph_index INTEGER NOT NULL,
      country_id INTEGER NOT NULL,
      feedback TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (resolution_id) REFERENCES resolutions(id),
      FOREIGN KEY (country_id) REFERENCES countries(id),
      UNIQUE(resolution_id, paragraph_index, country_id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS conference_state (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT UNIQUE NOT NULL,
      value TEXT NOT NULL
    )
  `);

  // ═══ v3 TABLES ═══

  database.run(`
    CREATE TABLE IF NOT EXISTS broadcasts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER NOT NULL,
      message TEXT NOT NULL,
      priority TEXT DEFAULT 'normal',
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (sender_id) REFERENCES countries(id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      delegate_id INTEGER NOT NULL,
      table_number TEXT,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT DEFAULT 'open',
      assigned_to INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (delegate_id) REFERENCES countries(id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS media_feed (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      content TEXT,
      link TEXT,
      media_type TEXT DEFAULT 'moment',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (author_id) REFERENCES countries(id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS attendance_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      country_id INTEGER UNIQUE NOT NULL,
      first_login TEXT DEFAULT (datetime('now')),
      total_sustains INTEGER DEFAULT 0,
      total_speeches INTEGER DEFAULT 0,
      total_amendments INTEGER DEFAULT 0,
      FOREIGN KEY (country_id) REFERENCES countries(id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS speaker_timer (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      committee_id TEXT UNIQUE NOT NULL,
      current_speaker_id INTEGER,
      seconds_remaining INTEGER DEFAULT 90,
      is_running INTEGER DEFAULT 0,
      auto_next INTEGER DEFAULT 1,
      started_at TEXT,
      FOREIGN KEY (current_speaker_id) REFERENCES countries(id)
    )
  `);

  // ═══ v4 TABLES ═══

  database.run(`
    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      grade TEXT NOT NULL,
      email TEXT NOT NULL,
      telegram TEXT NOT NULL,
      dietary TEXT DEFAULT 'None',
      dob TEXT,
      city_tashkent INTEGER DEFAULT 1,
      attendance_prob TEXT DEFAULT '100%',
      role_type TEXT DEFAULT 'delegate',
      preferences TEXT DEFAULT '',
      experience TEXT DEFAULT '',
      tech_skills TEXT DEFAULT '',
      chair_experience TEXT DEFAULT '',
      chair_motivation TEXT DEFAULT '',
      committee_prefs TEXT DEFAULT '{}',
      questions TEXT DEFAULT '',
      commitment INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending',
      assigned_committee TEXT,
      assigned_country TEXT,
      generated_pin TEXT,
      reviewed_by INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (reviewed_by) REFERENCES countries(id)
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS uploaded_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      uploader_id INTEGER NOT NULL,
      committee_visibility TEXT DEFAULT 'ALL',
      description TEXT DEFAULT '',
      file_size INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (uploader_id) REFERENCES countries(id)
    )
  `);

  // ═══ SETTINGS & CMS TABLES ═══

  database.run(`
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  database.run(`
    CREATE TABLE IF NOT EXISTS site_people (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL, -- 'organizer', 'chair', 'co_chair'
      name TEXT NOT NULL,
      role_label TEXT NOT NULL,
      bio TEXT,
      committee TEXT,
      photo_path TEXT,
      sort_order INTEGER DEFAULT 0
    )
  `);

  // ═══ SEED ═══
  const count = database.exec("SELECT COUNT(*) as c FROM countries");
  if (count[0].values[0][0] === 0) {
    await seedData(database);
  }

  // Seed conference state
  const stateCountResult = database.exec("SELECT COUNT(*) FROM conference_state");
  if (stateCountResult[0].values[0][0] === 0) {
    const stmt = database.prepare("INSERT INTO conference_state (key, value) VALUES (?, ?)");
    stmt.run('current_phase', '1');

    for (const c of COMMITTEES) {
      stmt.run(`current_phase_${c}`, '1');
      stmt.run(`gavel_${c}`, '0'); // Also seed gavel state for each committee
    }
    stmt.free();
    console.log("✅ Conference state initialized (Global + Committees)");
  }

  // Seed roles
  const roleCount = database.exec("SELECT COUNT(*) FROM roles");
  if (roleCount[0].values[0][0] === 0) {
    seedRoles(database);
  }

  // Seed speaker timers
  const timerCount = database.exec("SELECT COUNT(*) FROM speaker_timer");
  if (timerCount[0].values[0][0] === 0) {
    for (const c of COMMITTEES) {
      database.run("INSERT INTO speaker_timer (committee_id) VALUES (?)", [c]);
    }
  }

  // Seed site settings
  const siteSettingsCount = database.exec("SELECT COUNT(*) FROM site_settings");
  if (siteSettingsCount[0].values[0][0] === 0) {
    const defaultSettings = [
      ['hero_title', 'Model Of <span style="background: linear-gradient(135deg, #52b87a, #4ade80); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;">COP</span>'],
      ['hero_subtitle', 'IT Innovations for Global Climate Diplomacy'],
      ['hero_venue', '📍 Muhammad al-Khwarizmi Specialized IT School • March 28, 2026'],
      ['registration_open', 'true'],
      ['registration_limit', '100'],
      ['event_date', '2026-03-28T09:00:00+05:00'],
      ['about_text', "Model Of COP brings together students to draft actionable climate policy resolutions using cutting-edge technology. As delegates, you'll represent nations and organizations in specialized committees, negotiate Mutirão-style, and build the school's own Eco-Union framework."]
    ];
    const stmt = database.prepare("INSERT INTO site_settings (key, value) VALUES (?, ?)");
    for (const [k, v] of defaultSettings) { stmt.run([k, v]); }
    stmt.free();
  }

  // Seed default people
  const peopleCount = database.exec("SELECT COUNT(*) FROM site_people");
  if (peopleCount[0].values[0][0] === 0) {
    const people = [
      ['organizer', 'Admin User', 'Main Administrator', 'Full system oversight and platform management', null, 0],
      ['organizer', 'Project Manager', 'Project Manager', 'Awards, roadmap planning, and global strategy', null, 1],
      ['organizer', 'Event Manager', 'Event Manager', 'Logistics, broadcasts, and technical support', null, 2],
      ['organizer', 'HR Researcher', 'Academic Manager', 'Delegate statistics and placement', null, 3],
      ['chair', 'Admin User', 'Chair', 'Leading debates on emissions and temperature targets', 'Global Warming', 0],
      ['chair', 'Admin User', 'Chair', 'Navigating water scarcity and river management policy', 'Water Issues', 1],
      ['chair', 'Admin User', 'Chair', 'Tackling timber trade and biodiversity protection', 'Deforestation', 2],
      ['chair', 'Admin User', 'Chair', 'Clean energy transition and emissions standards', 'Air Pollution', 3],
      ['chair', 'Admin User', 'Chair', 'Agriculture waste and land degradation solutions', 'Soil Pollution', 4]
    ];
    const stmt = database.prepare("INSERT INTO site_people (category, name, role_label, bio, committee, sort_order) VALUES (?, ?, ?, ?, ?, ?)");
    for (const p of people) { stmt.run(p); }
    stmt.free();
  }

  saveDb();
  console.log('✅ Database initialized successfully');

  // ═══ COALITIONS ═══
  database.run(`CREATE TABLE IF NOT EXISTS coalitions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    purpose TEXT NOT NULL,
    committee TEXT NOT NULL,
    leader_id INTEGER NOT NULL,
    status TEXT DEFAULT 'pending', -- 'pending', 'approved'
    main_resolution TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (leader_id) REFERENCES countries(id)
  )`);

  database.run(`CREATE TABLE IF NOT EXISTS coalition_members (
    coalition_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT DEFAULT 'member', -- 'leader', 'co-leader', 'member'
    has_written_resolution BOOLEAN DEFAULT 0,
    individual_resolution TEXT,
    PRIMARY KEY (coalition_id, user_id),
    FOREIGN KEY (coalition_id) REFERENCES coalitions(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES countries(id) ON DELETE CASCADE
  )`);

  database.run(`CREATE TABLE IF NOT EXISTS coalition_requests (
    coalition_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    votes_yes TEXT DEFAULT '[]', -- JSON array of member IDs who voted YES
    status TEXT DEFAULT 'pending', -- 'pending', 'accepted', 'rejected'
    PRIMARY KEY (coalition_id, user_id),
    FOREIGN KEY (coalition_id) REFERENCES coalitions(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES countries(id) ON DELETE CASCADE
  )`);

  database.run(`CREATE TABLE IF NOT EXISTS coalition_chat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    coalition_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    message TEXT NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (coalition_id) REFERENCES coalitions(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
  )`);

  saveDb();
  return database;
}

// ═══ 5 COMMITTEES ═══
const COMMITTEES = [
  'Global Warming',
  'Water Issues',
  'Deforestation',
  'Air Pollution',
  'Soil Pollution',
];

function seedRoles(database) {
  const roles = [
    { name: 'MAIN_ADMIN', label: 'Main Administrator', perms: '*' },
    { name: 'PROJECT_MANAGER', label: 'Project Manager', perms: 'awards:manage,roadmap:manage,broadcast,committees:all,statistics,applications:manage' },
    { name: 'EVENT_MANAGER', label: 'Event Manager', perms: 'broadcast,support:view,committees:all,applications:manage,documents:upload' },
    { name: 'CHAIR', label: 'Committee Chair', perms: 'speakers:manage,speakers:timer,gavel,amendments:review,voting:toggle,resolutions:create,export,documents:upload' },
    { name: 'CO_CHAIR', label: 'Committee Co-Chair', perms: 'speakers:manage,speakers:timer,gavel,amendments:review,documents:upload' },
    { name: 'MEDIA', label: 'Media Team', perms: 'media:post,committees:all' },
    { name: 'HR_RESEARCHER', label: 'HR / Researcher', perms: 'statistics,committees:all,applications:manage' },
    { name: 'delegate', label: 'Delegate', perms: 'resolutions:create,chat,vote,feedback,amendments:submit' },
  ];
  const stmt = database.prepare("INSERT INTO roles (name, label, permissions) VALUES (?, ?, ?)");
  for (const r of roles) { stmt.run([r.name, r.label, r.perms]); }
  stmt.free();
}

async function seedData(database) {
  const accounts = [
    // ═══ CHAIRS (5) — PIN 2222 ═══
    { name: 'Chair Global Warming', bloc: null, pin: '2222', role: 'staff', system_role: 'CHAIR', committee: 'Global Warming', assigned_committee: 'Global Warming', is_bloc_leader: 0, flag: '🪑' },
    { name: 'Chair Water Issues', bloc: null, pin: '2222', role: 'staff', system_role: 'CHAIR', committee: 'Water Issues', assigned_committee: 'Water Issues', is_bloc_leader: 0, flag: '🪑' },
    { name: 'Chair Deforestation', bloc: null, pin: '2222', role: 'staff', system_role: 'CHAIR', committee: 'Deforestation', assigned_committee: 'Deforestation', is_bloc_leader: 0, flag: '🪑' },
    { name: 'Chair Air Pollution', bloc: null, pin: '2222', role: 'staff', system_role: 'CHAIR', committee: 'Air Pollution', assigned_committee: 'Air Pollution', is_bloc_leader: 0, flag: '🪑' },
    { name: 'Chair Soil Pollution', bloc: null, pin: '2222', role: 'staff', system_role: 'CHAIR', committee: 'Soil Pollution', assigned_committee: 'Soil Pollution', is_bloc_leader: 0, flag: '🪑' },

    // ═══ CO-CHAIRS (5) — PIN 2222 ═══
    { name: 'Co-Chair Global Warming', bloc: null, pin: '2222', role: 'staff', system_role: 'CO_CHAIR', committee: 'Global Warming', assigned_committee: 'Global Warming', is_bloc_leader: 0, flag: '🪑' },
    { name: 'Co-Chair Water Issues', bloc: null, pin: '2222', role: 'staff', system_role: 'CO_CHAIR', committee: 'Water Issues', assigned_committee: 'Water Issues', is_bloc_leader: 0, flag: '🪑' },
    { name: 'Co-Chair Deforestation', bloc: null, pin: '2222', role: 'staff', system_role: 'CO_CHAIR', committee: 'Deforestation', assigned_committee: 'Deforestation', is_bloc_leader: 0, flag: '🪑' },
    { name: 'Co-Chair Air Pollution', bloc: null, pin: '2222', role: 'staff', system_role: 'CO_CHAIR', committee: 'Air Pollution', assigned_committee: 'Air Pollution', is_bloc_leader: 0, flag: '🪑' },
    { name: 'Co-Chair Soil Pollution', bloc: null, pin: '2222', role: 'staff', system_role: 'CO_CHAIR', committee: 'Soil Pollution', assigned_committee: 'Soil Pollution', is_bloc_leader: 0, flag: '🪑' },

    // ═══ ADMIN & MANAGERS — PIN 0000 ═══
    { name: 'Admin User', bloc: null, pin: '0000', role: 'secretariat', system_role: 'MAIN_ADMIN', committee: null, assigned_committee: null, is_bloc_leader: 0, flag: '🌐' },
    { name: 'Project Manager', bloc: null, pin: '0000', role: 'staff', system_role: 'PROJECT_MANAGER', committee: null, assigned_committee: null, is_bloc_leader: 0, flag: '📋' },
    { name: 'Event Manager', bloc: null, pin: '0000', role: 'staff', system_role: 'EVENT_MANAGER', committee: null, assigned_committee: null, is_bloc_leader: 0, flag: '🎯' },

    // ═══ MEDIA (2) — PIN 3333 ═══
    { name: 'Media Team 1', bloc: null, pin: '3333', role: 'staff', system_role: 'MEDIA', committee: null, assigned_committee: null, is_bloc_leader: 0, flag: '📸' },
    { name: 'Media Team 2', bloc: null, pin: '3333', role: 'staff', system_role: 'MEDIA', committee: null, assigned_committee: null, is_bloc_leader: 0, flag: '🎥' },

    // ═══ HR — PIN 4444 ═══
    { name: 'HR Researcher', bloc: null, pin: '4444', role: 'staff', system_role: 'HR_RESEARCHER', committee: null, assigned_committee: null, is_bloc_leader: 0, flag: '📊' },

    // ═══ SAMPLE DELEGATES (10) — PIN 1234 ═══
    { name: 'Uzbekistan', bloc: 'Central Asia', pin: '1234', role: 'delegate', system_role: 'delegate', committee: 'Global Warming', assigned_committee: 'Global Warming', is_bloc_leader: 1, flag: '🇺🇿' },
    { name: 'Maldives', bloc: 'AOSIS', pin: '1234', role: 'delegate', system_role: 'delegate', committee: 'Global Warming', assigned_committee: 'Global Warming', is_bloc_leader: 0, flag: '🇲🇻' },
    { name: 'Ethiopia', bloc: 'African Group', pin: '1234', role: 'delegate', system_role: 'delegate', committee: 'Water Issues', assigned_committee: 'Water Issues', is_bloc_leader: 1, flag: '🇪🇹' },
    { name: 'Netherlands', bloc: 'EU', pin: '1234', role: 'delegate', system_role: 'delegate', committee: 'Water Issues', assigned_committee: 'Water Issues', is_bloc_leader: 0, flag: '🇳🇱' },
    { name: 'Brazil', bloc: 'G77', pin: '1234', role: 'delegate', system_role: 'delegate', committee: 'Deforestation', assigned_committee: 'Deforestation', is_bloc_leader: 1, flag: '🇧🇷' },
    { name: 'Indonesia', bloc: 'G77', pin: '1234', role: 'delegate', system_role: 'delegate', committee: 'Deforestation', assigned_committee: 'Deforestation', is_bloc_leader: 0, flag: '🇮🇩' },
    { name: 'China', bloc: 'G77', pin: '1234', role: 'delegate', system_role: 'delegate', committee: 'Air Pollution', assigned_committee: 'Air Pollution', is_bloc_leader: 1, flag: '🇨🇳' },
    { name: 'India', bloc: 'G77', pin: '1234', role: 'delegate', system_role: 'delegate', committee: 'Air Pollution', assigned_committee: 'Air Pollution', is_bloc_leader: 0, flag: '🇮🇳' },
    { name: 'Australia', bloc: 'Umbrella', pin: '1234', role: 'delegate', system_role: 'delegate', committee: 'Soil Pollution', assigned_committee: 'Soil Pollution', is_bloc_leader: 1, flag: '🇦🇺' },
    { name: 'Nigeria', bloc: 'African Group', pin: '1234', role: 'delegate', system_role: 'delegate', committee: 'Soil Pollution', assigned_committee: 'Soil Pollution', is_bloc_leader: 0, flag: '🇳🇬' },
  ];

  const stmt = database.prepare(
    "INSERT INTO countries (name, bloc, pin, role, system_role, committee, assigned_committee, is_bloc_leader, flag_emoji) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  );
  for (const a of accounts) {
    const hashedPin = bcrypt.hashSync(a.pin, 10);
    stmt.run([a.name, a.bloc, hashedPin, a.role, a.system_role, a.committee, a.assigned_committee, a.is_bloc_leader, a.flag]);
  }
  stmt.free();
  const delegateCount = accounts.filter(a => a.role === 'delegate').length;
  const staffCount = accounts.length - delegateCount;
  console.log(`🌍 Seeded ${accounts.length} accounts (${delegateCount} delegates + ${staffCount} staff)`);
  console.log('   Delegate PIN: 1234 | Chair PIN: 2222 | Admin PIN: 0000');
  console.log('   Media PIN: 3333 | HR PIN: 4444');
  console.log(`   Committees: ${COMMITTEES.join(', ')}`);
}

module.exports = { getDb, saveDb, initializeDatabase, COMMITTEES };
