/** The app's button: one height, radius and set of states, in four weights. */
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import styles from './ui.module.css';

type Variant = 'secondary' | 'primary' | 'ghost' | 'danger';

/** The screen width below which the words give way, by the name each `collapse` goes by. */
const COLLAPSES = {
  always: styles.collapse,
  wide: styles.collapseWide,
  narrow: styles.collapseNarrow,
} as const;

type Props = Readonly<
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
    variant?: Variant;
    size?: 'md' | 'sm';
    icon?: IconName;
    /** Wide screens show the words beside the picture; narrow ones show the picture alone. */
    collapse?: boolean | 'wide' | 'narrow';
    children: ReactNode;
  }
>;

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  collapse,
  className,
  title,
  children,
  type = 'button',
  ...rest
}: Props) {
  const classes = [
    styles.btn,
    variant !== 'secondary' && styles[variant],
    size === 'sm' && styles.sm,
    collapse && icon && COLLAPSES[collapse === true ? 'always' : collapse],
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    // The tooltip repeats the words, for the narrow screen where only the picture shows.
    <button
      {...rest}
      type={type}
      className={classes}
      title={title ?? (collapse && typeof children === 'string' ? children : undefined)}
    >
      {icon && (
        <span className={styles.icon}>
          <Icon name={icon} size={size === 'sm' ? 16 : 18} />
        </span>
      )}
      <span className={styles.label}>{children}</span>
    </button>
  );
}

/** A button that is only a picture. The label is its name for screen readers and its tooltip. */
export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'md',
  className,
  ...rest
}: Readonly<
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> & {
    label: string;
    icon: IconName;
    variant?: Variant;
    size?: 'md' | 'sm';
  }
>) {
  const classes = [
    styles.btn,
    variant !== 'secondary' && styles[variant],
    size === 'sm' && styles.sm,
    styles.iconOnly,
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button type="button" {...rest} className={classes} aria-label={label} title={label}>
      <Icon name={icon} size={size === 'sm' ? 16 : 18} />
    </button>
  );
}
