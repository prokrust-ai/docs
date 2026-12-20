---
title: Configure OIDC sign-in
sidebar_label: OIDC authentication
description: Set up browser sign-in with your identity provider.
---

Use OpenID Connect (OIDC) to let people sign in to Prokrust with their organization’s account. First verify sign-in. Then [grant access to a workspace](./rbac.md). A successful sign-in alone gives the user no workspace permissions.

Use the [installed chart version](../operations/upgrade.md#keep-the-installed-chart), `system.yaml` and the namespace you chose at installation. The examples use `sso` as the provider ID. Choose an ID that you can keep in callback URLs and workspace bindings.

## Register the Web app

1. [Route HTTPS traffic](./networking.md#give-users-https-access) from your public origin to the Web API. Forward the UI, authentication paths and API requests on the same host.
2. Register a confidential client with your identity provider. Enable the authorization code flow with PKCE using S256. Prokrust requests fresh authentication with `prompt=login` and `max_age=0`. The provider must return a current `auth_time` in the signed ID token.
3. Register the exact redirect URI `<origin>/auth/callback/<provider-id>`. For example, use `https://ml.example.org/auth/callback/sso` for the origin `https://ml.example.org`.
4. Copy the issuer URL and client ID from your provider. Ask the provider to include group membership as an array of strings in the ID token. The [workspace example](./rbac.md#match-a-group-to-the-account) uses the `groups` claim.

The issuer must match the token’s issuer exactly. Preserve a trailing slash if the issuer includes one. The browser origin must use HTTPS and have no path or trailing slash.

## Prepare shared sessions

When you enable OIDC, the System chart starts one Redis instance. All Web API replicas use it to validate browser sessions. Check that your cluster can provision a persistent volume for Redis. If Redis becomes unavailable, the Web API cannot validate sessions.

Use your secret manager to create two Secrets in `SYSTEM_NAMESPACE`. The names below are examples. Keep the credential values out of Helm files.

- Put the OIDC client secret in key `client-secret` of `browser-client`.
- In `browser-sessions`, put the Redis access rules in `users.acl`. Disable the default user with `user default reset off`. Enable a dedicated user with a password for the Web API. Restrict its keys to `~prokrust:<system-namespace>:auth:*`. Allow `GET`, `GETDEL`, `SET`, `SETEX`, `DEL`, `HGET`, `HSET`, `EVALSHA` and `SCRIPT LOAD`. The Web API uses Redis scripts to check the revision and rotate sessions.
- In the same Secret, set `redis-url` to `redis://<user>:<encoded-password>@prokrust-session-redis.<system-namespace>.svc:6379`. Use the Redis user from the access rules. Substitute the actual System namespace and URL-encode the credentials.

## Configure the provider

Merge the following settings into `system.yaml`. Keep the existing `global` settings. Replace the example origin, issuer, client ID and destination range.

```yaml
web-api:
  webApi:
    browserOrigin: https://ml.example.org
global:
  oidc:
    enabled: true
    revision: 1
    sessionSecret: browser-sessions
    providerEgressCIDRs: [203.0.113.40/32]
    providers:
      sso:
        issuer: https://id.example.org/
        clientId: prokrust-web
        clientSecret:
          name: browser-client
          key: client-secret
        groupsClaim: groups
```

- `web-api.webApi.browserOrigin` sets the public origin used for the callback and browser requests. Use the origin you registered.
- `global.oidc.enabled` switches browser sign-in from Kubernetes tokens to OIDC. Clients that send a Kubernetes bearer token still authenticate through Kubernetes.
- `global.oidc.revision` identifies the authentication configuration. Start at `1` for a new setup. Increase it for changes to providers, credentials or approved workspace accounts.
- `global.oidc.sessionSecret` names the Secret with the Redis access rules and connection URL.
- `global.oidc.providerEgressCIDRs` permits HTTPS from the Web API to your provider. Include the destinations for discovery, signing keys and token exchange.
- `global.oidc.providers.sso` defines the provider named `sso`. Use its `issuer` and the registered `clientId`. Set `clientSecret.name` and `clientSecret.key` to the Secret and key you created.
- `groupsClaim` names the top-level ID token claim used for group rules. Omit it if you grant access by subject alone. If the provider needs an extra scope for groups, set `scopes` under `sso`. Include `openid` and any scopes you still need from the defaults, `email` and `profile`. Omit `offline_access`.

### Optional Redis settings

The chart uses the [official Redis image](https://hub.docker.com/_/redis) and the cluster's default storage class. You can omit the entire `global.oidc.redis` block.

- **Registry mirror.** Set `global.oidc.redis.image` to the full image reference from your mirror, including its tag or SHA-256 digest. If the mirror requires authentication, add its pull Secret to [`global.imagePullSecrets`](../installation/system.md#image-pull-secrets) in `system.yaml`.
- **Storage class.** Set `global.oidc.redis.storageClassName` if you need a different storage class or the cluster has no default.

## Apply the System settings

Use the installed release name and its complete values. Keep any additional values files in their original order.

```bash
helm upgrade prokrust-system oci://ar.prokrust.io/charts/prokrust-system \
  --version "$CHART_VERSION" \
  --namespace "$SYSTEM_NAMESPACE" -f system.yaml --timeout 10m
kubectl -n "$SYSTEM_NAMESPACE" rollout status statefulset/prokrust-session-redis --timeout=5m
kubectl -n "$SYSTEM_NAMESPACE" rollout status deployment/prokrust-web-api --timeout=5m
```

Wait for both rollouts. If Redis stays pending, check the volume claim and the image pull events. If the API stays unready, check the Secret keys, Redis access and the configuration revision.

## Test sign-in

Use your own public origin in this check.

```bash
curl -fsS https://ml.example.org/auth/providers |
  jq -e '.providers[] | select(.id == "sso" and .login_url == "/auth/login/sso")'
```

The matching entry confirms that the Web API advertises the provider. Open `/ui/` on the same origin. Select **Sign in with SSO** and complete sign-in. With multiple providers, select the provider by ID.

If the provider rejects the redirect, compare the entire callback URL with its registration. If you see **No workspaces available**, sign-in succeeded. Continue with [workspace access](./rbac.md).

Sessions last up to one hour and end earlier if the ID token expires. Sign in again to pick up group changes. A new authentication revision invalidates existing sessions. To restore earlier settings, apply them with a **higher** revision. Redis rejects stale revisions and different settings under the same revision.
