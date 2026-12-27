/**
 * Hides a sale's customer phone and email from everyone but admins and the sale's own rep, on EVERY sales response (list, detail, create,
 * validate, export rows, edit requests). Done at the controller boundary rather than per service method,
 * because many methods return the raw sale and a new one must not be able to forget it. The stored value is
 * untouched. The rep who made the sale sees it (2026-12-28), so they can spot a wrong number and request a fix;
 * a manager does not. — Redwave 2026-12-27/28, common/privacy/private-contact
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
    return next.handle().pipe(map((body) => redactCustomerContact(body, user?.repId ?? null)));
  }
}
