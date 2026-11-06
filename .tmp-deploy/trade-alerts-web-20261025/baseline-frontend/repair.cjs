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
            let newContent = content.replace(/\b(uppercase|tracking-widest|tracking-wide|tracking-tighter)\b/g, '');
            newContent = newContent.replace(/\bfont-black\b/g, 'font-bold');
            if (content !== newContent) {
                fs.writeFileSync(fullPath, newContent, 'utf-8');
            }
        }
    }
}
processDir('F:/Unstandardized_Products/NST/frontend/src/pages');
processDir('F:/Unstandardized_Products/NST/frontend/src/components');
