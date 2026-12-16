export function notice(text: string): void {
  const p = document.createElement('p')
  p.className = 'notice'
  p.role = 'alert'
  p.textContent = text
  document.body.append(p)
}
