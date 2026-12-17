import rateLimit from "express-rate-limit";

const rateLimitHandler = (_req: any, res: any, _next: any, options: any) => {
    res.status(options.statusCode).json({
        success: false,
        message: options.message,
        errors: null,
    });
};

export const limiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    limit: 500,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: (req) => (req.originalUrl || req.url || "").startsWith("/api/logs"),
    handler: rateLimitHandler,
});

export const forgotPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 5,
    message: "Too many password reset requests from this IP. Please try again after 15 minutes.",
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: rateLimitHandler,
});

export const resetPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 15,
    message: "Too many password reset attempts from this IP. Please try again after 15 minutes.",
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: rateLimitHandler,
});
