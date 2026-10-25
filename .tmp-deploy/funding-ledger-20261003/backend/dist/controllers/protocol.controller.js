"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const protocol_middleware_1 = require("../middlewares/protocol.middleware");
const protocol_feed_service_1 = require("../services/protocol-feed.service");
const protocol_arbitration_service_1 = require("../services/protocol-arbitration.service");
const router = (0, express_1.Router)();
function handleError(res, error) {
    const status = error?.statusCode || 500;
    res.status(status).json({
        success: false,
        error: error?.message || 'Protocol API error',
        code: error?.code,
        details: error?.details,
    });
}
router.post('/feed-requests', (0, protocol_middleware_1.requireProtocolAuth)(), async (req, res) => {
    try {
        const result = await (0, protocol_feed_service_1.createProtocolFeedRequest)(req.protocolClient, req.body);
        res.status(result.created ? 201 : 200).json({
            success: true,
            created: result.created,
            order: (0, protocol_feed_service_1.formatProtocolOrder)(result.order),
        });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.get('/feed-requests', (0, protocol_middleware_1.requireProtocolAuth)(), async (req, res) => {
    try {
        const result = await (0, protocol_feed_service_1.listProtocolOrders)(req.protocolClient, req.query);
        res.json({ success: true, ...result });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.get('/feed-requests/:orderId/status', (0, protocol_middleware_1.requireProtocolAuth)(), async (req, res) => {
    try {
        const order = await (0, protocol_feed_service_1.getProtocolOrderStatus)(req.protocolClient, req.params.orderId);
        res.json({ success: true, order });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.get('/feed-requests/:orderId/result', (0, protocol_middleware_1.requireProtocolAuth)(), async (req, res) => {
    try {
        const result = await (0, protocol_feed_service_1.getProtocolOrderResult)(req.protocolClient, req.params.orderId);
        res.json({ success: true, ...result });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.post('/arbitration/cases', (0, protocol_middleware_1.requireProtocolAuth)(), async (req, res) => {
    try {
        const result = await (0, protocol_arbitration_service_1.createProtocolArbitrationCase)(req.protocolClient, req.body);
        res.status(result.created ? 201 : 200).json({
            success: true,
            created: result.created,
            case: (0, protocol_arbitration_service_1.formatProtocolArbitrationCase)(result.case),
        });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.get('/arbitration/cases', (0, protocol_middleware_1.requireProtocolAuth)(), async (req, res) => {
    try {
        const result = await (0, protocol_arbitration_service_1.listProtocolArbitrationCases)(req.protocolClient, req.query);
        res.json({ success: true, ...result });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.get('/arbitration/cases/:caseId', (0, protocol_middleware_1.requireProtocolAuth)(), async (req, res) => {
    try {
        const item = await (0, protocol_arbitration_service_1.getProtocolArbitrationCase)(req.protocolClient, req.params.caseId);
        res.json({ success: true, case: item });
    }
    catch (error) {
        handleError(res, error);
    }
});
exports.default = router;
//# sourceMappingURL=protocol.controller.js.map