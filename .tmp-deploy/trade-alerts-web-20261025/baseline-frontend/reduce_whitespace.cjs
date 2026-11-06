const fs = require('fs');
const path = require('path');

const descriptions = {
    'MyOrders.tsx': '全生命周期资产跟踪与阶段清算管理。',
    'OrderDetail.tsx': '针对独立资产标的之结构性衍生品执行面板。',
    'CreateSellerOrder.tsx': '锁定履约保证金，结构化发售资产风险敞口凭证。',
    'CreateBuyerRFQ.tsx': '定义底层资产标的参数，向全网发起询价征集 (RFQ)。',
    'FeederPanel.tsx': '安全链口资产底价断言与结算清盘溯源中心。',
    'SeatManagement.tsx': '配置质押头寸以确立网络承销资质与节点权限。',
    'PointsCenter.tsx': '聚合共识激励发放与网络原生价值分配枢纽。',
    'SellerHall.tsx': '全局挂单浏览库，即刻锁定未对冲之期权保护协议。',
    'BuyerHall.tsx': '实时监控开放式需求参数，抢先投报定制化做市报价。',
    'OrderMarket.tsx': '全网未结算及悬空询价单据的实时高频集散阵地。',
    'SubmitQuotePage.tsx': '精算履约底金，针对目标询价执行保额承保金提交。',
    'UserProfile.tsx': '实体关联账户权益总览、流动性快照及链上方轨迹。',
    'Leaderboard.tsx': '全局网络的做市活跃度与节点采信评级实时排名。'
};

const pagesDir = 'src/pages';
const files = fs.readdirSync(pagesDir).filter(f => f.endsWith('.tsx'));

files.forEach(f => {
    const fullPath = path.join(pagesDir, f);
    let content = fs.readFileSync(fullPath, 'utf8');
    let changed = false;

    // 1. Refactor description
    if (descriptions[f]) {
        content = content.replace(/description=["'][^"']+["']/g, `description="${descriptions[f]}"`);
        content = content.replace(/description=\{[^}]+\}/g, `description="${descriptions[f]}"`);
        changed = true;
    }

    // 2. Reduce padding in main containers globally (regex to target the typical wrapper div)
    content = content.replace(/max-w-\[1280px\] mx-auto (?:px-\d+ |)pt-8( pb-16| pt-8|)/g, (match, suffix) => {
        return match.replace(/pt-8/g, 'pt-0 md:pt-4');
    });
    content = content.replace(/max-w-\[1280px\] mx-auto px-6 py-20/g, 'max-w-[1280px] mx-auto px-6 py-8 md:py-12');
    content = content.replace(/max-w-\[1280px\] mx-auto px-6 py-12/g, 'max-w-[1280px] mx-auto px-6 py-6 md:py-10');
    
    // 3. Normalize any explicit oversized button classes inside PageHeader or generally standard buttons.
    // The prompt says "PageHeader的action区尺寸和按钮高度要与官网一致，不要 oversized。"
    // Since we mapped the ActionButton to UI.tsx, I will just ensure the classes don't override padding.
    content = content.replace(/(<ActionButton[^>]+className=["'][^"']*)py-\d(?:|\.\d)([^"']*["'])/g, '$1$2'); // Strip manual vertical padding
    content = content.replace(/(<ActionButton[^>]+className=["'][^"']*)px-\d(?:|\.\d)([^"']*["'])/g, '$1$2'); // Strip manual horizontal padding
    
    fs.writeFileSync(fullPath, content, 'utf8');
});

console.log("Global Page Adjustments Complete");
