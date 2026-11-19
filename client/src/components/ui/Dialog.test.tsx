import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Dialog } from './Dialog';

it('restores body scrolling when a dialog unmounts during its exit animation', () => {
  const previousOverflow = document.body.style.overflow;
  const prototype = HTMLDialogElement.prototype;
  const { showModal, close } = prototype;
  Object.assign(prototype, {
    showModal(this: HTMLDialogElement) { this.open = true; },
    close(this: HTMLDialogElement) { this.open = false; },
  });
  document.body.style.overflow = 'auto';
  const onClose = vi.fn();
  try {
    const { rerender, unmount } = render(
      <Dialog title="Test dialog" open onClose={onClose}>Content</Dialog>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    rerender(<Dialog title="Test dialog" open={false} onClose={onClose}>Content</Dialog>);
    unmount();
    expect(document.body.style.overflow).toBe('auto');
  } finally {
    Object.assign(prototype, { showModal, close });
    document.body.style.overflow = previousOverflow;
  }
});
