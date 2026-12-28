// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pencil, Plus, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Screen } from '../shell/screen';
import { GroupHeading } from './group-heading';
import { NavRow } from './nav-row';
import { Gone } from './states';
import { TitleAction } from './title-action';

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('a group heading', () => {
  it('is a heading of level 2 with the name', () => {
    render(<GroupHeading name="Overdue" />);
    expect(screen.getByRole('heading', { level: 2, name: 'Overdue' })).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('with a link has its name as the link, and the key opens it', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<GroupHeading name="Kitchen" link={{ href: '#kitchen', onClick }} />);
    const link = within(screen.getByRole('heading', { level: 2 })).getByRole('link', {
      name: 'Kitchen',
    });
    expect(link.getAttribute('href')).toBe('#kitchen');
    await user.tab();
    expect(document.activeElement).toBe(link);
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('with overdue items names its link by how many', () => {
    render(<GroupHeading name="Kitchen" overdue={1} link={{ href: '#kitchen' }} />);
    expect(screen.getByRole('link', { name: 'Kitchen, 1 overdue' })).toBeTruthy();
  });

  it('with none overdue names its link by the name alone', () => {
    render(<GroupHeading name="Kitchen" overdue={0} link={{ href: '#kitchen' }} />);
    expect(screen.getByRole('link', { name: 'Kitchen' })).toBeTruthy();
  });

  it('shows the circle of the overdue ones', () => {
    render(<GroupHeading name="Kitchen" overdue={7} link={{ href: '#kitchen' }} />);
    expect(screen.getByText('7')).toBeTruthy();
  });

  it('puts the names skipped before its own, in the same link', () => {
    render(
      <GroupHeading
        name="Humidifier"
        way={['Closet', 'Nightstand']}
        link={{ href: '#humidifier' }}
      />,
    );
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]!.textContent).toMatch(/Closet.*Nightstand.*Humidifier/);
    expect(screen.getByRole('link', { name: /Closet.*Nightstand.*Humidifier/ })).toBeTruthy();
  });

  it('with names skipped and items overdue, says both in its name', () => {
    render(
      <GroupHeading
        name="Humidifier"
        way={['Closet']}
        overdue={2}
        link={{ href: '#humidifier' }}
      />,
    );
    expect(screen.getByRole('link', { name: /^Closet.*Humidifier, 2 overdue$/ })).toBeTruthy();
  });

  it('with no link says how many are overdue in its own name', () => {
    render(<GroupHeading name="Right here" overdue={2} count={5} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Right here, 2 overdue' })).toBeTruthy();
  });

  it('shows a count at the right', () => {
    render(<GroupHeading name="Kitchen" count={14} />);
    expect(screen.getByText('14')).toBeTruthy();
    expect(screen.queryByText('No items')).toBeNull();
  });

  it('shows a count of zero as "No items"', () => {
    render(<GroupHeading name="Kitchen" count={0} />);
    expect(screen.getByText('No items')).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
  });

  it('shows no count where none is given', () => {
    render(<GroupHeading name="Kitchen" />);
    expect(screen.queryByText('No items')).toBeNull();
  });

  it('shows what it holds in place of the count', () => {
    render(
      <GroupHeading name="2026" count={3}>
        <span>$1,149</span>
      </GroupHeading>,
    );
    expect(screen.getByText('$1,149')).toBeTruthy();
    expect(screen.queryByText('3')).toBeNull();
  });
});

describe('a title action', () => {
  it('is one button named by its label, and Enter and Space press it', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<TitleAction icon={Plus} label="Add an item" onClick={onClick} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add an item' }));
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('is named by its label with another icon too', () => {
    render(<TitleAction icon={Pencil} label="Edit" onClick={() => {}} />);
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
  });
});

describe('a screen with actions', () => {
  it('stands them beside the title, so the title is still its name', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Screen
        name="Supplies"
        actions={<TitleAction icon={Plus} label="Add an item" onClick={onClick} />}
      >
        <p>list</p>
      </Screen>,
    );
    const title = screen.getByRole('heading', { level: 1, name: 'Supplies' });
    const add = screen.getByRole('button', { name: 'Add an item' });
    expect(title.contains(add)).toBe(false);
    await user.tab();
    expect(document.activeElement).toBe(add);
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('with none renders as it did: a title and what it holds', () => {
    render(
      <Screen name="Supplies">
        <p>list</p>
      </Screen>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Supplies' })).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('a row that leads on', () => {
  const inList = (row: ReactNode) => render(<ul>{row}</ul>);

  it('is a list item with one link around its label and its value', () => {
    inList(<NavRow label="Currency" value="EUR" href="#currency" />);
    const item = screen.getByRole('listitem');
    const links = within(item).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute('href')).toBe('#currency');
    expect(screen.getByRole('link', { name: /Currency.*EUR/ })).toBeTruthy();
  });

  it('with no value is named by its label, and an icon adds nothing to the name', () => {
    inList(<NavRow icon={Settings} label="Settings" href="#settings" />);
    expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy();
  });

  it('is followed by Tab and Enter', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    inList(<NavRow label="Settings" href="#settings" onClick={onClick} />);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Settings' }));
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('a place or an item that is gone', () => {
  it.each([
    ['place', 'This place is no longer here.', 'Go to Rooms', '#rooms'],
    ['item', 'This item is no longer here.', 'Go to Supplies', '#supplies'],
  ] as const)('says so, as an alert with a link on, for a %s', async (what, words, step, href) => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Gone what={what} href={href} onClick={onClick} />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain(words);
    const link = within(alert).getByRole('link', { name: step });
    expect(link.getAttribute('href')).toBe(href);
    await user.tab();
    expect(document.activeElement).toBe(link);
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
