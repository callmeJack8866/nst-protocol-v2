const fs = require('fs');
const path = require('path');

const pagesDir = 'src/pages';
const files = fs.readdirSync(pagesDir).filter(f => f.endsWith('.tsx'));

files.forEach(f => {
    let fullPath = path.join(pagesDir, f);
    let content = fs.readFileSync(fullPath, 'utf8');

    // Remove `mb-6` or `mb-8` wrappers around PageHeader if it just wraps it
    // Example: <div className="mb-6">\n<PageHeader ... />\n</div>
    content = content.replace(/<div className="mb-6(?: flex justify-between items-end)?">\s*(<PageHeader[\s\S]*?\/>)\s*(<StatusBadge[\s\S]*?\/>)?\s*<\/div>/g, (match, p1, p2) => {
        if (p2) {
            // merge status badge into PageHeader action
            return p1.replace('/>', ` action={${p2}} />`);
        } else {
            return p1;
        }
    });

    content = content.replace(/<div className="mb-8">\s*(<PageHeader[\s\S]*?\/>)\s*<\/div>/g, '$1');

    fs.writeFileSync(fullPath, content, 'utf8');
});

console.log('Wrappers removed.');
