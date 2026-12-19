import type { AnchorHTMLAttributes, Ref } from 'react';
import { Link, useInRouterContext } from 'react-router';
import { ADMIN_BASENAME } from '../app/routes';

export interface AdminLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  /** A path inside the admin, without /admin ('/edit/5'). */
  to: string;
  ref?: Ref<HTMLAnchorElement>;
}

/**
 * A link to an admin screen: a router Link inside the admin, a plain link with /admin in front elsewhere (a plugin
 * module page mounted outside the router, a test).
 */
export function AdminLink({ to, ...rest }: AdminLinkProps) {
  const inRouter = useInRouterContext();
  if (inRouter) return <Link {...rest} to={to} />;
  return <a {...rest} href={to === '/' ? ADMIN_BASENAME : `${ADMIN_BASENAME}${to}`} />;
}
