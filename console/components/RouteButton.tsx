import { Link } from '@heroui/react';
import type { ButtonProps } from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import type { ReactNode } from 'react';

type RouteButtonProps = Pick<ButtonProps, 'variant' | 'size' | 'className'> & {
  href: string;
  children: ReactNode;
};

/**
 * A HeroUI Link with the same visual contract as a Button.
 *
 * Navigation is an anchor, not a button. Keeping that distinction avoids
 * React Aria's "Expected <button>, got <a>" warning while preserving the
 * shared HeroUI button treatment for route actions.
 */
export function RouteButton({ href, children, variant = 'primary', size = 'md', className }: RouteButtonProps) {
  return (
    <Link
      href={href}
      data-variant={variant}
      data-size={size}
      className={`${buttonVariants({ variant, size })} route-button bindle-action ${className ?? ''}`.trim()}
    >
      {children}
    </Link>
  );
}
