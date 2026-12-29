/** A Q made of the same square dots as the texture. */
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 5 5" aria-hidden="true" shapeRendering="crispEdges">
      <path d="M1 0h3v1H1zM0 1h1v3H0zM4 1h1v2H4zM1 4h2v1H1zM3 3h1v1H3zM4 4h1v1H4z" fill="currentColor" />
    </svg>
  );
}
