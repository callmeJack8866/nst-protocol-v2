const fs = require('fs');

function applyLineRegex(file, bad, good) {
    let lines = fs.readFileSync(file, 'utf-8').split('\n');
    lines = lines.map(line => line.replace(bad, good));
    fs.writeFileSync(file, lines.join('\n'), 'utf-8');
}

applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateBuyerRFQ.tsx', /'流通代码",, /, "'流通代码', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateBuyerRFQ.tsx', /'管辖区",, /, "'管辖区', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateBuyerRFQ.tsx', /'入表标的价",, /, "'入表标的价', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateBuyerRFQ.tsx', /'名义本金总敞口",, /, "'名义本金总敞口', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateBuyerRFQ.tsx', /'期望结算日距 \(天\)",, /, "'期望结算日距 (天)', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateBuyerRFQ.tsx', /'卖方压柜底线率",, /, "'卖方压柜底线率', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateBuyerRFQ.tsx', /'仲裁容忍窗口 \(天\)",, /, "'仲裁容忍窗口 (天)', ");

applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateSellerOrder.tsx', /'流通代码",, /, "'流通代码', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateSellerOrder.tsx', /'抛包名义额",, /, "'抛包名义额', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateSellerOrder.tsx', /'一次性划扣权益比例",, /, "'一次性划扣权益比例', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/CreateSellerOrder.tsx', /立项发卖单"\}/, "立项发卖单'}");


applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /'询价征集单",, /, "'询价征集单', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /'持续投报中",, /, "'持续投报中', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /'被签署锁定",, /, "'被签署锁定', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /'初馈确认期",, /, "'初馈确认期', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /'承保生存期",, /, "'承保生存期', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /'待双方结算",, /, "'待双方结算', ");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /'已销账"\];/, "'已销账'];");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /都在本核心仪表中完成。"\}/, "都在本核心仪表中完成。'}");
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/OrderDetail.tsx', /不=/, "不服并弹起反冲裁决</ActionButton>");

// Also for Leaderboard.tsx
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/Leaderboard.tsx', /梯排位"\},/, '梯排位"},');
// Just manually fix the quote issues
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/Leaderboard.tsx', /title="全网贡献值阶梯排位"\}/, 'title="全网贡献值阶梯排位"');
applyLineRegex('F:/Unstandardized_Products/NST/frontend/src/pages/Leaderboard.tsx', /description="综合计算的参与方活跃网络指数排名。"\}/, 'description="基于聚合共识算力、报价响应率和结算体量综合计算的参与方活跃网络指数排名。"');

console.log("Syntax phase 4 applied");
