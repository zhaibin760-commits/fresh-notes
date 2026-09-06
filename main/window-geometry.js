function clampInt(value, minimum, maximum) {
  return Math.round(Math.max(minimum, Math.min(value, maximum)));
}

function onAnyDisplay(screen, bounds) {
  return screen.getAllDisplays().some((display) => {
    const area = display.workArea;
    return bounds.x < area.x + area.width - 60 && bounds.x + bounds.width > area.x + 60 &&
      bounds.y >= area.y - 4 && bounds.y < area.y + area.height - 60;
  });
}

function placeOnScreen(screen, bounds, minimumWidth, minimumHeight) {
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = clampInt(bounds.width, minimumWidth, area.width);
  const height = clampInt(bounds.height, minimumHeight, area.height);
  return {
    x: Math.round(Math.max(area.x, Math.min(bounds.x, area.x + area.width - width))),
    y: Math.round(Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))),
    width,
    height,
  };
}

function detachedGeometry(screen, bounds, minimumWidth, minimumHeight) {
  const area = screen.getPrimaryDisplay().workArea;
  const geometry = {
    width: clampInt(Number.isFinite(bounds?.width) ? bounds.width : 260, minimumWidth, area.width),
    height: clampInt(Number.isFinite(bounds?.height) ? bounds.height : 220, minimumHeight, area.height),
  };
  if (!Number.isFinite(bounds?.x) || !Number.isFinite(bounds?.y)) return geometry;
  const rect = { x: bounds.x, y: bounds.y, width: geometry.width, height: geometry.height };
  return onAnyDisplay(screen, rect) ? placeOnScreen(screen, rect, minimumWidth, minimumHeight) : geometry;
}

module.exports = { detachedGeometry, onAnyDisplay, placeOnScreen };
