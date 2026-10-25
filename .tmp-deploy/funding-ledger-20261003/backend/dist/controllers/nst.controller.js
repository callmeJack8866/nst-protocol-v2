"use strict";
/**
 * Legacy NST protocol facade.
 *
 * FeedEngine is now the generic feed-price platform. NST remains a first
 * external client and keeps these routes for backward compatibility.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const nst_middleware_1 = require("../middlewares/nst.middleware");
const nst_funding_service_1 = require("../services/nst-funding.service");
const protocol_feed_service_1 = require("../services/protocol-feed.service");
const protocol_arbitration_service_1 = require("../services/protocol-arbitration.service");
const router = (0, express_1.Router)();
router.get('/order/:orderId/funding', nst_middleware_1.requireApiKey, async (req, res) => {
    try {
        const ledger = await (0, nst_funding_service_1.getFundingLedger)(Number(req.params.orderId), Number(req.query.chainId || 97));
        res.setHeader('Cache-Control', 'no-store');
        res.json({ success: true, ledger });
    }
    catch (error) {
        handleError(res, error);
    }
});
function handleError(res, error) {
    const status = error?.statusCode || 500;
    res.status(status).json({
        success: false,
        error: error?.message || 'NST protocol API error',
        code: error?.code,
        details: error?.details,
    });
}
router.post('/request-feed', nst_middleware_1.requireApiKey, async (req, res) => {
    try {
        const result = await (0, protocol_feed_service_1.createProtocolFeedRequest)(req.protocolClient, req.body);
        const order = (0, protocol_feed_service_1.formatProtocolOrder)(result.order);
        res.status(result.created ? 201 : 200).json({
            success: true,
            created: result.created,
            order,
        });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.get('/order/:orderId/status', nst_middleware_1.requireApiKey, async (req, res) => {
    try {
        const order = await (0, protocol_feed_service_1.getProtocolOrderStatus)(req.protocolClient, req.params.orderId);
        res.json({ success: true, order });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.get('/order/:orderId/result', nst_middleware_1.requireApiKey, async (req, res) => {
    try {
        const result = await (0, protocol_feed_service_1.getProtocolOrderResult)(req.protocolClient, req.params.orderId);
        res.json({ success: true, ...result });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.get('/orders', nst_middleware_1.requireApiKey, async (req, res) => {
    try {
        const result = await (0, protocol_feed_service_1.listProtocolOrders)(req.protocolClient, req.query);
        res.json({ success: true, ...result });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.post('/arbitration/cases', nst_middleware_1.requireApiKey, async (req, res) => {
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
router.get('/arbitration/cases', nst_middleware_1.requireApiKey, async (req, res) => {
    try {
        const result = await (0, protocol_arbitration_service_1.listProtocolArbitrationCases)(req.protocolClient, req.query);
        res.json({ success: true, ...result });
    }
    catch (error) {
        handleError(res, error);
    }
});
router.get('/arbitration/cases/:caseId', nst_middleware_1.requireApiKey, async (req, res) => {
    try {
        const item = await (0, protocol_arbitration_service_1.getProtocolArbitrationCase)(req.protocolClient, req.params.caseId);
        res.json({ success: true, case: item });
    }
    catch (error) {
        handleError(res, error);
    }
});
exports.default = router;
//# sourceMappingURL=nst.controller.js.map