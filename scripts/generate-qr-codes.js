const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const { initializeDatabase, getDb } = require('../db/schema');

const QR_DIR = path.join(__dirname, '..', 'public', 'qr-codes');

async function generateQRCodes() {
    // Ensure output directory exists
    if (!fs.existsSync(QR_DIR)) {
        fs.mkdirSync(QR_DIR, { recursive: true });
    }

    await initializeDatabase();
    const db = await getDb();

    const result = db.exec("SELECT id, name, role FROM countries ORDER BY name");
    if (result.length === 0) {
        console.log('No countries found in database');
        return;
    }

    const cols = result[0].columns;
    const countries = result[0].values.map(row => {
        const obj = {};
        cols.forEach((col, i) => obj[col] = row[i]);
        return obj;
    });

    // Base URL — update this to your server's IP on the local network
    const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

    console.log(`\n🔲 Generating QR codes for ${countries.length} countries...\n`);

    for (const country of countries) {
        const loginUrl = `${BASE_URL}/?auto=${encodeURIComponent(country.name)}`;
        const filename = country.name.toLowerCase().replace(/\s+/g, '-') + '.png';
        const filepath = path.join(QR_DIR, filename);

        await QRCode.toFile(filepath, loginUrl, {
            width: 400,
            margin: 2,
            color: {
                dark: '#1a3a2a',
                light: '#ffffff'
            }
        });

        console.log(`  ✅ ${country.name} → ${filename}`);
    }

    console.log(`\n🎉 All QR codes saved to: ${QR_DIR}\n`);
    console.log(`Note: QR codes link to auto-login page. Delegates still need to enter their PIN.`);
    console.log(`Update BASE_URL env variable for your local network IP.\n`);
}

generateQRCodes().catch(console.error);
