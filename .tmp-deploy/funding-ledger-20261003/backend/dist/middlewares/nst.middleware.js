"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clearApiKeyCache = void 0;
exports.requireApiKey = requireApiKey;
exports.optionalApiKey = optionalApiKey;
const protocol_middleware_1 = require("./protocol.middleware");
Object.defineProperty(exports, "clearApiKeyCache", { enumerable: true, get: function () { return protocol_middleware_1.clearApiKeyCache; } });
/**
 * Legacy NST compatibility middleware.
 *
 * New integrations should use /api/v1 with signed X-Feed-* headers.
 * /api/nst keeps accepting configured legacy x-api-key clients and maps them
 * into the ProtocolClient tables for isolation, quotas, usage logs and webhooks.
 */
function requireApiKey(req, res, next) {
    (0, protocol_middleware_1.requireProtocolAuth)({ allowLegacyUnsigned: true })(req, res, next);
}
function optionalApiKey(req, _res, next) {
    const hasApiKey = Boolean(req.headers['x-feed-api-key'] || req.headers['x-api-key']);
    if (!hasApiKey)
        return next();
    (0, protocol_middleware_1.requireProtocolAuth)({ allowLegacyUnsigned: true })(req, _res, next);
}
//# sourceMappingURL=nst.middleware.js.map