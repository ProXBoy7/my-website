const { getDb, saveDb } = require('./db/schema');

async function migrate() {
    const db = await getDb();
    console.log("Running migration...");

    try {
        // Add committee to awards
        db.run("ALTER TABLE awards ADD COLUMN committee TEXT");
        console.log("Added committee column to awards.");
    } catch (err) {
        if (err.message.includes("duplicate column name")) {
            console.log("Column committee already exists, skipping.");
        } else {
            console.error("Migration error (committee):", err.message);
        }
    }

    try {
        // Add certificate_url to awards
        db.run("ALTER TABLE awards ADD COLUMN certificate_url TEXT");
        console.log("Added certificate_url column to awards.");
    } catch (err) {
        if (err.message.includes("duplicate column name")) {
            console.log("Column certificate_url already exists, skipping.");
        } else {
            console.error("Migration error (certificate_url):", err.message);
        }
    }

    saveDb();
    console.log("Migration finished.");
}

migrate();
