const fs = require('fs');

function fixSyntax(file) {
    let content = fs.readFileSync(file, 'utf-8');
    content = content.replace(/\?\/span>/g, '</span>');
    content = content.replace(/\?\/div>/g, '</div>');
    content = content.replace(/\?\/h3>/g, '</h3>');
    content = content.replace(/\?\/h4>/g, '</h4>');
    content = content.replace(/\?\/p>/g, '</p>');
    
    // Fix string endings
    content = content.replace(/。"\?/g, '。"');
    content = content.replace(/单"\?/g, '单"');
    content = content.replace(/位"\?/g, '位"');
    content = content.replace(/较"\?/g, '较"');
    content = content.replace(/查"\?/g, '查"');
    content = content.replace(/方。"\?/g, '方。"');
    
    // Fix array elements
    content = content.replace(/单",\?/g, '单",');
    content = content.replace(/中",\?/g, '中",');
    content = content.replace(/定",\?/g, '定",');
    content = content.replace(/期",\?/g, '期",');
    content = content.replace(/算",\?/g, '算",');

    // Fix file start ?
    content = content.replace(/^\?import/, 'import');

    // Assorted custom leftovers
    content = content.replace(/配置发售\?\(Seller Deal\)/g, '配置发售单 (Seller Deal)');
    content = content.replace(/预测期权权利金收\?/g, '预测期权权利金收益');
    content = content.replace(/单\?/g, '单');
    content = content.replace(/立项发卖\?/g, '立项发卖单');
    content = content.replace(/本轮次奖池估\?\(NST\)/g, '本轮次奖池估值 (NST)');
    content = content.replace(/采集工作量评\?\(PTS\)/g, '采集工作量评级 (PTS)');
    content = content.replace(/状态审\?/g, '状态审批');
    content = content.replace(/派发买方询价\?\(RFQ\)/g, '派发买方询价单 (RFQ)');
    content = content.replace(/收割率:\? /g, '收割率: ');

    fs.writeFileSync(file, content, 'utf-8');
}

const files = [
    'F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx',
    'F:/Unstandardized_Products/NST/frontend/src/pages/OrderMarket.tsx',
    'F:/Unstandardized_Products/NST/frontend/src/pages/Leaderboard.tsx',
    'F:/Unstandardized_Products/NST/frontend/src/pages/CreateBuyerRFQ.tsx',
    'F:/Unstandardized_Products/NST/frontend/src/pages/CreateSellerOrder.tsx'
];

for (const f of files) {
    fixSyntax(f);
}
console.log('Syntax fixes applied');
