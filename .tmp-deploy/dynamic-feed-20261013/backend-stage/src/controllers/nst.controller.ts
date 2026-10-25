/**
 * Legacy NST protocol facade.
 *
 * FeedEngine is now the generic feed-price platform. NST remains a first
 * external client and keeps these routes for backward compatibility.
 */

import { Router, Request, Response } from 'express';
import { requireApiKey } from '../middlewares/nst.middleware';
import { getFundingLedger } from '../services/nst-funding.service';
import {
    createProtocolFeedRequest,
    formatProtocolOrder,
    getProtocolOrderResult,
    getProtocolOrderStatus,
    listProtocolOrders,
} from '../services/protocol-feed.service';
import {
    createProtocolArbitrationCase,
    formatProtocolArbitrationCase,
    getProtocolArbitrationCase,
    listProtocolArbitrationCases,
} from '../services/protocol-arbitration.service';

const router = Router();

router.get('/order/:orderId/funding', requireApiKey, async (req: Request, res: Response) => {
    try {
        const ledger = await getFundingLedger(Number(req.params.orderId), Number(req.query.chainId || 97));
        res.setHeader('Cache-Control', 'no-store');
        res.json({ success: true, ledger });
    } catch (error) { handleError(res, error); }
});

function handleError(res: Response, error: any): void {
    const status = error?.statusCode || 500;
    res.status(status).json({
        success: false,
        error: error?.message || 'NST protocol API error',
        code: error?.code,
        details: error?.details,
    });
}

router.post('/request-feed', requireApiKey, async (req: Request, res: Response) => {
    try {
        const result = await createProtocolFeedRequest(req.protocolClient, req.body);
        const order = formatProtocolOrder(result.order);
        res.status(result.created ? 201 : 200).json({
            success: true,
            created: result.created,
            order,
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/order/:orderId/status', requireApiKey, async (req: Request, res: Response) => {
    try {
        const order = await getProtocolOrderStatus(req.protocolClient, req.params.orderId);
        res.json({ success: true, order });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/order/:orderId/result', requireApiKey, async (req: Request, res: Response) => {
    try {
        const result = await getProtocolOrderResult(req.protocolClient, req.params.orderId);
        res.json({ success: true, ...result });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/orders', requireApiKey, async (req: Request, res: Response) => {
    try {
        const result = await listProtocolOrders(req.protocolClient, req.query as Record<string, unknown>);
        res.json({ success: true, ...result });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/arbitration/cases', requireApiKey, async (req: Request, res: Response) => {
    try {
        const result = await createProtocolArbitrationCase(req.protocolClient, req.body);
        res.status(result.created ? 201 : 200).json({
            success: true,
            created: result.created,
            case: formatProtocolArbitrationCase(result.case),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/arbitration/cases', requireApiKey, async (req: Request, res: Response) => {
    try {
        const result = await listProtocolArbitrationCases(req.protocolClient, req.query as Record<string, unknown>);
        res.json({ success: true, ...result });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/arbitration/cases/:caseId', requireApiKey, async (req: Request, res: Response) => {
    try {
        const item = await getProtocolArbitrationCase(req.protocolClient, req.params.caseId);
        res.json({ success: true, case: item });
    } catch (error) {
        handleError(res, error);
    }
});

export default router;
