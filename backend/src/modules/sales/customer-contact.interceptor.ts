/**
 * Hides a sale's customer phone and email from everyone but admins, on EVERY sales response (list, detail, create,
 * validate, export rows, edit requests). Done at the controller boundary rather than per service method,
 * because many methods return the raw sale and a new one must not be able to forget it. The stored value is
 * untouched; writes still work (a rep types the phone, it is saved, and it is hidden from them afterwards).
 * — Redwave 2026-12-27, common/privacy/private-contact
 */
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { redactCustomerContact, seesPrivateContact } from '../../common/privacy/private-contact';

@Injectable()
export class CustomerContactInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (user && seesPrivateContact(user)) return next.handle();
    return next.handle().pipe(map((body) => redactCustomerContact(body)));
  }
}
