import type { Request, Response, NextFunction, RequestHandler } from 'express';
import httpStatus from 'http-status-codes';
import type { ConfigType } from '@common/config';

const ALLOWED_METHODS = ['GET', 'POST'];

// No config dependency — stays as a plain function
export const opaMethodFilterMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  if (!ALLOWED_METHODS.includes(req.method.toUpperCase())) {
    res.status(httpStatus.METHOD_NOT_ALLOWED).json({ message: `Method ${req.method} is not allowed on OPA evaluate endpoints` });
    return;
  }
  next();
};

// Evaluate requires a document path: an empty one would be forwarded to GET /v1/data/ and dump OPA's whole data document
export const opaPathRequiredMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  if (req.path === '/' || req.path === '') {
    res.status(httpStatus.BAD_REQUEST).json({ message: 'Missing OPA document path' });
    return;
  }
  next();
};

export const createOpaEnvironmentMiddleware = (config: ConfigType): RequestHandler => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const { environment } = req.params;

    if (environment === undefined || environment.length === 0) {
      res.status(httpStatus.BAD_REQUEST).json({ message: 'Missing environment parameter' });
      return;
    }

    // hasOwn, not `in`: `in` also matches inherited keys (toString, constructor, __proto__)
    if (!Object.hasOwn(config.get('opa.servers') ?? {}, environment)) {
      res.status(httpStatus.NOT_FOUND).json({ message: `OPA environment '${environment}' not found` });
      return;
    }

    next();
  };
};
