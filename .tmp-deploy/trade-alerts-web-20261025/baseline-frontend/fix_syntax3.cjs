const fs = require('fs');

function applyRegex(file, bad, good) {
    let content = fs.readFileSync(file, 'utf-8');
    content = content.replace(bad, good);
    fs.writeFileSync(file, content, 'utf-8');
}

applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateBuyerRFQ.tsx', /",\?/g, '",');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateBuyerRFQ.tsx', /距 \(天\)",/g, '距 (天)",');  
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateSellerOrder.tsx', /",\?/g, '",');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /反冲裁决\/ActionButton>/g, '反冲裁决</ActionButton>');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /单",\?/g, '单",');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /中",\?/g, '中",');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /定",\?/g, '定",');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /期",\?/g, '期",');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /算",\?/g, '算",');

applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderMarket.tsx', /个存活\?\/span>/g, '个存活</span>');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderMarket.tsx', /区\?\/div>/g, '区</div>');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderMarket.tsx', /额\?\/div>/g, '额</div>');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderMarket.tsx', /单。\?\/div>/g, '单。</div>');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderMarket.tsx', /书。\?\/div>/g, '书。</div>');

applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/Leaderboard.tsx', /同\?步中/g, '同步中');
applyRegex('F:/Unstandardized_Products/NST/frontend/src/pages/Leaderboard.tsx', /阶排位"\?/g, '梯排位"');

console.log("Syntax phase 3 applied");
