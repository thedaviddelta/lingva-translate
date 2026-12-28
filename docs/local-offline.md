# Start the provisioned local image without network access

Provision the local volume before restarting with LINGVA_OFFLINE=1 and --network none. Use docker exec to query localhost:3000. Missing mandatory resources must be supplied first. This startup flag does not firewall optional remote providers.
