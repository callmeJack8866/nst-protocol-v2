const fs = require('fs');
const path = require('path');
const files = fs.readdirSync('src/pages').map(f => path.join('src/pages', f));
files.forEach(f => {
    if(f.endsWith('.tsx')) {
        const content = fs.readFileSync(f, 'utf8');
        const match = content.match(/<PageHeader[\s\S]*?\/>/);
        if(match) console.log(`--- ${f} ---\n${match[0]}\n`);
    }
});
