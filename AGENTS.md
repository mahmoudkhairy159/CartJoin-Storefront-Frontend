# AGENTS.md

This Angular application serves the customer storefront for each tenant. Read
`README.md` and `CODING-STANDARDS.md`.

- Verify customer and guest API changes against `../CartJoin-Backend` under
  `Modules/<Name>/routes/user-api.php` and the corresponding resources, requests and
  middleware. Preserve the tenant identity and session handling in the existing
  interceptors.
- Use the established Noir and Ivory themes and shared storefront components.
  Keep English and Arabic messages, RTL and accessible interaction states in sync.
- Use the scripts in `package.json` for builds, type checking and translation
  fragment merges. Changes to guest and authenticated flows should preserve the
  separate route and session behavior.
