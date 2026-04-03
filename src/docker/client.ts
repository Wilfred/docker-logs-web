import Docker from 'dockerode';

let docker: Docker | null = null;

export function getDockerClient(): Docker {
  if (!docker) {
    docker = new Docker({ socketPath: '/var/run/docker.sock' });
  }
  return docker;
}

export function setDockerClient(client: Docker): void {
  docker = client;
}
