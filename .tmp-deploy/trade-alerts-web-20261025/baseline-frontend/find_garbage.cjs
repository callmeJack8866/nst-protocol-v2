const fs = require('fs');
const path = require('path');

function processDir(dir) {
    const files = fs.readdirSync(dir);
    for (const file of files) {
        const fullPath = path.join(dir, file);
        if (fs.statSync(fullPath).isDirectory()) {
            processDir(fullPath);
        } else if (fullPath.endsWith('.tsx') || fullPath.endsWith('.ts')) {
             let content = fs.readFileSync(fullPath, 'utf-8');
             let lines = content.split('\n');
             lines.forEach((line, i) => {
                 if (line.includes('')) {
                     console.log(`${fullPath}:${i+1}: ${line.trim()}`);
                 }
             });
        }
    }
}

processDir('F:/Unstandardized_Products/NST/frontend/src/pages');
processDir('F:/Unstandardized_Products/NST/frontend/src/components');
