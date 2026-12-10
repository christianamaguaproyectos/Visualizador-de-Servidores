import { escapeHtml } from '/js/dominios/ui-system/seguridadHtml.js';

// Se re-exporta para no romper a quien la importaba desde aquí
export { escapeHtml };

export function formatearUsuarioFila(user) {
  const id = Number(user.id) || 0;
  const username = escapeHtml(user.username || '');
  const nombre = escapeHtml(user.name || '');
  const email = escapeHtml(user.email || '');
  // Lista blanca: el rol se usa también como clase CSS
  const role = ['admin', 'viewer', 'superadmin'].includes(user.role) ? user.role : 'viewer';
  const estado = user.active ? 'Activo' : 'Inactivo';
  const ultimoLogin = user.last_login
    ? new Date(user.last_login).toLocaleString('es-ES')
    : 'Nunca';

  return `
    <tr>
      <td><strong>${username}</strong></td>
      <td>${nombre}</td>
      <td>${email || '—'}</td>
      <td><span class="user-role ${role}">${role}</span></td>
      <td>
        <span class="user-status ${user.active ? 'active' : 'inactive'}"></span>
        ${estado}
      </td>
      <td>${escapeHtml(ultimoLogin)}</td>
      <td>
        <div class="user-actions">
          <button class="btn-edit" data-action="editar" data-user-id="${id}"><span class="ic ic-lapiz" aria-hidden="true"></span>Editar</button>
          <button class="btn-edit" data-action="password" data-user-id="${id}"><span class="ic ic-clave" aria-hidden="true"></span>Contraseña</button>
          <button class="btn-delete btn-color-ambar" data-action="inhabilitar" data-user-id="${id}" data-username="${username}"><span class="ic ic-prohibido" aria-hidden="true"></span>Inhabilitar</button>
          <button class="btn-delete" data-action="eliminar_permanente" data-user-id="${id}" data-username="${username}"><span class="ic ic-basura" aria-hidden="true"></span>Eliminar</button>
        </div>
      </td>
    </tr>
  `;
}
