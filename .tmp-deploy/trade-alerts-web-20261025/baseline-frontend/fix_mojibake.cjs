const fs = require('fs');
const path = require('path');
const iconv = require('iconv-lite');

function processDir(dir) {
    const files = fs.readdirSync(dir);
    for (const file of files) {
        const fullPath = path.join(dir, file);
        if (fs.statSync(fullPath).isDirectory()) {
            processDir(fullPath);
        } else if (fullPath.endsWith('.tsx') || fullPath.endsWith('.ts')) {
             if (['UserProfile.tsx', 'SubmitQuotePage.tsx', 'SeatManagement.tsx', 'UI.tsx'].includes(file)) continue;

             let content = fs.readFileSync(fullPath, 'utf-8');
             
             if (content.includes('涓') || content.includes('鎺') || content.includes('鍏') || content.includes('涔') || content.includes('鐠') || content.includes('鍗')) {
                 try {
                     let buf = iconv.encode(content, 'gbk');
                     let restored = iconv.decode(buf, 'utf-8');
                     fs.writeFileSync(fullPath, restored, 'utf-8');
                     console.log('Restored mojibake in: ' + fullPath);
                 } catch(e) { }
             }
        }
    }
}

processDir('F:/Unstandardized_Products/NST/frontend/src/pages');
processDir('F:/Unstandardized_Products/NST/frontend/src/components');
processDir('F:/Unstandardized_Products/NST/frontend/src');
