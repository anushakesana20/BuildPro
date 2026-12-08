// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import HouseGalleryModal from '@/components/HouseGalleryModal';
import HouseCardImage from '@/components/HouseCardImage';
import { HOUSE_TYPES } from '@/data/constants';
import { photosForHouseType } from '@/data/housePhotos';

afterEach(cleanup);
const house = (id: string) => HOUSE_TYPES.find(h => h.id === id)!;

describe('house gallery modal', () => {
  it('shows a real photograph with its credit, numbered (never front/rear/left/right)', () => {
    render(<HouseGalleryModal house={house('3bhk')} selected={false} onSelect={() => {}} onClose={() => {}} />);
    const img = screen.getAllByRole('img').find(i => /reference photograph 1/.test(i.getAttribute('alt') ?? ''))!;
    expect(img.getAttribute('src')).toBe(photosForHouseType('3bhk')[0].url);
    expect(screen.getByText('Photo by Curtis Adams on Pexels')).toBeTruthy();
    expect(screen.queryByText(/front elevation|rear elevation|left side|right side/i)).toBeNull();
    expect(img.className).toMatch(/object-contain/);          // never stretched
  });
  it('next / previous / thumbnails move through the photographs; keyboard works; Escape closes', () => {
    const onClose = vi.fn();
    const n = photosForHouseType('3bhk').length;
    render(<HouseGalleryModal house={house('3bhk')} selected={false} onSelect={() => {}} onClose={onClose} />);
    expect(screen.getByText(`1 / ${n}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next photograph' }));
    expect(screen.getByText(`2 / ${n}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous photograph' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous photograph' }));
    expect(screen.getByText(`${n} / ${n}`)).toBeTruthy();       // wraps
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText(`1 / ${n}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Photograph 3' }));
    expect(screen.getByText(`3 / ${n}`)).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
  it('a photograph that fails to load is dropped; when all fail the plan-based views are shown instead', () => {
    render(<HouseGalleryModal house={house('1bhk')} selected={false} onSelect={() => {}} onClose={() => {}} />);
    const total = photosForHouseType('1bhk').length;
    fireEvent.error(screen.getByAltText(/reference photograph 1/));
    expect(screen.getByText(`1 / ${total - 1}`)).toBeTruthy();
    for (let i = 0; i < total - 1; i++) fireEvent.error(screen.getByAltText(/reference photograph 1/));
    expect(screen.getByRole('tab', { name: /Plan-based views/ }).getAttribute('aria-selected')).toBe('true');
    expect((screen.getByRole('tab', { name: /Photographs/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByAltText(/generated illustration/)).toBeTruthy();
  });
  it('a type with no photograph (Modern House) opens on the plan-based views and says they are illustrations', () => {
    render(<HouseGalleryModal house={house('modern-house')} selected={false} onSelect={() => {}} onClose={() => {}} />);
    expect(screen.getByRole('tab', { name: /Plan-based views/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText(/Generated illustrations of one sample/)).toBeTruthy();
  });
  it('Select calls onSelect with the house', () => {
    const onSelect = vi.fn();
    render(<HouseGalleryModal house={house('duplex')} selected={false} onSelect={onSelect} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /^Select Duplex/ }));
    expect(onSelect).toHaveBeenCalledWith(house('duplex'));
  });
});

describe('house card image fallbacks', () => {
  it('photo -> generated illustration -> plain placeholder', () => {
    render(<div className="relative"><HouseCardImage house={house('villa')} /></div>);
    fireEvent.error(screen.getByAltText(/reference photograph/));
    expect(screen.getByText('Illustration')).toBeTruthy();
    fireEvent.error(screen.getByAltText(/generated illustration/));
    expect(screen.getByRole('img', { name: /no image available/ })).toBeTruthy();
  });
  it('a type without a photograph starts on the illustration', () => {
    render(<div className="relative"><HouseCardImage house={house('modern-house')} /></div>);
    expect(screen.getByAltText(/generated illustration/)).toBeTruthy();
  });
});
