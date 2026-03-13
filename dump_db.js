const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'db', 'cop.db');

async function main() {
    const SQL = await initSqlJs();
    const buffer = fs.readFileSync(DB_PATH);
    const db = new SQL.Database(buffer);

    const result = db.exec("SELECT id, name, bloc, role, system_role, committee, assigned_committee, is_bloc_leader, flag_emoji, created_at FROM countries");
    if (result.length === 0) {
        console.log("No users found in countries table.");
    } else {
        console.log("### ACTIVE USERS (Countries Table)");
        const columns = result[0].columns;
        const values = result[0].values;
        console.log("| " + columns.join(" | ") + " |");
        console.log("| " + columns.map(() => "---").join(" | ") + " |");
        for (const row of values) {
            console.log("| " + row.map(v => v === null ? "null" : String(v).replace(/\|/g, "\\|")).join(" | ") + " |");
        }
    }

    const appResult = db.exec("SELECT id, full_name, role_type, status, assigned_committee, assigned_country FROM applications");
    if (appResult.length > 0) {
        console.log("\n### APPLICATIONS");
        const columns = appResult[0].columns;
        const values = appResult[0].values;
        console.log("| " + columns.join(" | ") + " |");
        console.log("| " + columns.map(() => "---").join(" | ") + " |");
        for (const row of values) {
            console.log("| " + row.map(v => v === null ? "null" : String(v).replace(/\|/g, "\\|")).join(" | ") + " |");
        }
    }
}

main().catch(console.error);
