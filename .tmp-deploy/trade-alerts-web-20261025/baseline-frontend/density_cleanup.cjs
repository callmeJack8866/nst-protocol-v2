const fs = require('fs');
const path = require('path');

const pagesDir = 'src/pages';
const files = fs.readdirSync(pagesDir).filter(f => f.endsWith('.tsx'));

files.forEach(f => {
    let fullPath = path.join(pagesDir, f);
    let content = fs.readFileSync(fullPath, 'utf8');
    
    // Check if there are instances of <div className="grid..."> <StatCard /> </div> wrapped in SectionCard
    // SectionCard > div > grid > StatCard
    // If StatCard is inside a SectionCard, it might look like a card inside a card. We might be okay with that, 
    // it looks like a metric block. Or we can just strip borders from grid containers.
    
    // Globally condense spacing
    content = content.replace(/space-y-10/g, 'space-y-5');
    content = content.replace(/space-y-8/g, 'space-y-5');
    content = content.replace(/space-y-12/g, 'space-y-6');
    content = content.replace(/gap-10/g, 'gap-5');
    content = content.replace(/gap-8/g, 'gap-5');
    content = content.replace(/p-8 md:p-10/g, 'p-5 md:p-6');
    content = content.replace(/p-6/g, 'p-5 md:p-6');
    content = content.replace(/p-8/g, 'p-5 md:p-6');
    content = content.replace(/mb-10/g, 'mb-5');
    content = content.replace(/mb-8/g, 'mb-5');
    
    // DataTable body row density:
    // Change large cell paddings (like py-4 px-4) to py-3 px-4
    content = content.replace(/py-4 px-4/g, 'py-3 px-4');
    content = content.replace(/py-5 px-4/g, 'py-3.5 px-4');
    content = content.replace(/py-4 px-6/g, 'py-3 px-4');

    // Remove dashed borders / empty states that are too big
    content = content.replace(/border-dashed/g, 'border-dashed opacity-70');
    
    fs.writeFileSync(fullPath, content, 'utf8');
});

console.log('Global density improvements applied.');
