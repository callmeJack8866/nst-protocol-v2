import { Router, Request, Response } from 'express';
import { requireProtocolAuth } from '../middlewares/protocol.middleware';
import {
    createProtocolFeedRequest,
    formatProtocolOrder,
    getProtocolOrderResult,
    getProtocolOrderStatus,
    listProtocolOrders,
} from '../services/protocol-feed.service';
import {
    createProtocolArbitrationCase,
    getProtocolArbitrationCase,
    listProtocolArbitrationCases,
    formatProtocolArbitrationCase,
} from '../services/protocol-arbitration.service';

const router = Router();

function handleError(res: Response, error: any): void {
    const status = error?.statusCode || 500;
    res.status(status).json({
        success: false,
        error: error?.message || 'Protocol API error',
        code: error?.code,
        details: error?.details,
    });
}

router.post('/feed-requests', requireProtocolAuth(), async (req: Request, res: Response) => {
    try {
        const result = await createProtocolFeedRequest(req.protocolClient, req.body);
        res.status(result.created ? 201 : 200).json({
            success: true,
            created: result.created,
            order: formatProtocolOrder(result.order),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/feed-requests', requireProtocolAuth(), async (req: Request, res: Response) => {
    try {
        const result = await listProtocolOrders(req.protocolClient, req.query as Record<string, unknown>);
        res.json({ success: true, ...result });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/feed-requests/:orderId/status', requireProtocolAuth(), async (req: Request, res: Response) => {
    try {
        const order = await getProtocolOrderStatus(req.protocolClient, req.params.orderId);
        res.json({ success: true, order });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/feed-requests/:orderId/result', requireProtocolAuth(), async (req: Request, res: Response) => {
    try {
        const result = await getProtocolOrderResult(req.protocolClient, req.params.orderId);
        res.json({ success: true, ...result });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/arbitration/cases', requireProtocolAuth(), async (req: Request, res: Response) => {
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

router.get('/arbitration/cases', requireProtocolAuth(), async (req: Request, res: Response) => {
    try {
        const result = await listProtocolArbitrationCases(req.protocolClient, req.query as Record<string, unknown>);
        res.json({ success: true, ...result });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/arbitration/cases/:caseId', requireProtocolAuth(), async (req: Request, res: Response) => {
    try {
        const item = await getProtocolArbitrationCase(req.protocolClient, req.params.caseId);
        res.json({ success: true, case: item });
    } catch (error) {
        handleError(res, error);
    }
});

export default router;
