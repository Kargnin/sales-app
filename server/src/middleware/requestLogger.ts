import { Request, Response, NextFunction } from 'express';

export const requestLogger = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const start = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(
      JSON.stringify({
        level: 'info',
        requestId: req.requestId,
        method: req.method,
        route: req.route?.path,
        status: res.statusCode,
        durationMs: duration,
        timestamp: new Date().toISOString(),
      }),
    );
  });

  next();
};
