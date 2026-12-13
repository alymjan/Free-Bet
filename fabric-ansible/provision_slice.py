import ipaddress
from pathlib import Path
from fabrictestbed_extensions.fablib.fablib import FablibManager as fablib_manager

SLICE_NAME = "Alym-free-bet-rke2"
IMAGE = "default_ubuntu_22"
NODE_NAMES = ["node1", "node2", "node3"]
SUBNET = ipaddress.IPv4Network("192.168.1.0/24")

fablib = fablib_manager()

# 1. Renew bastion keys and persist config
fablib.verify_and_configure()
fablib.save_config()

def delete_existing_slice():
    try:
        old_slice = fablib.get_slice(name=SLICE_NAME)
        old_slice.delete()
    except Exception:
        pass

# 2. Rank active sites by available cores & disk (preferring spacious sites)
sites = fablib.list_sites(output="list", force_refresh=True)
candidates = [
    s for s in sites
    if s.get("state") == "Active"
    and s.get("cores_available", 0) >= 12
    and s.get("ram_available", 0) >= 24
    and s.get("disk_available", 0) >= 80
]
candidates.sort(
    key=lambda s: (s.get("cores_available", 0), s.get("disk_available", 0)),
    reverse=True,
)
if not candidates:
    raise RuntimeError("No FABRIC site currently has enough free resources.")

# 3. Try top candidate sites until one schedules all 3 nodes cleanly
slice_obj = None
for site_info in candidates[:6]:
    site = site_info["name"]
    delete_existing_slice()
    print(
        f"Trying site {site} "
        f"(cores={site_info['cores_available']}, ram={site_info['ram_available']}, disk={site_info['disk_available']})..."
    )
    try:
        candidate_slice = fablib.new_slice(name=SLICE_NAME)
        net = candidate_slice.add_l2network(name="rke2-vlan", subnet=SUBNET)
        for name in NODE_NAMES:
            node = candidate_slice.add_node(
                name=name, site=site, cores=2, ram=4, disk=15, image=IMAGE
            )
            iface = node.add_component(model="NIC_Basic", name="nic1").get_interfaces()[0]
            iface.set_mode("auto")
            net.add_interface(iface)

        candidate_slice.submit()
        slice_obj = candidate_slice
        print(f"Slice '{SLICE_NAME}' active on {site}!")
        break
    except Exception as e:
        print(f"Site {site} failed ({e}); trying next site...")

if slice_obj is None:
    raise RuntimeError("Failed to provision slice across top candidate sites.")

# 4. Wait for SSH and configure L2 VLAN IPs
slice_obj.wait_ssh(timeout=600, interval=10)
slice_obj.post_boot_config()

# 5. Collect management IPs and 192.168.1.x VLAN IPs, then write inventory.ini
bastion_host = fablib.get_bastion_host()
bastion_user = fablib.get_bastion_username()
bastion_key = fablib.get_bastion_key_location()
sliver_key = fablib.get_default_slice_private_key_file()

hosts_info = {}
for name in NODE_NAMES:
    node = slice_obj.get_node(name=name)
    mgmt_ip = str(node.get_management_ip())
    vlan_ip = str(node.get_interface(network_name="rke2-vlan").get_ip_addr())
    hosts_info[name] = (mgmt_ip, vlan_ip)
    print(f"{name}: mgmt={mgmt_ip}, vlan={vlan_ip}")

inventory_text = f"""[rke2_servers]
node1 ansible_host={hosts_info['node1'][0]} rke2_node_ip={hosts_info['node1'][1]}

[rke2_agents]
node2 ansible_host={hosts_info['node2'][0]} rke2_node_ip={hosts_info['node2'][1]}
node3 ansible_host={hosts_info['node3'][0]} rke2_node_ip={hosts_info['node3'][1]}

[rke2_cluster:children]
rke2_servers
rke2_agents

[rke2_cluster:vars]
ansible_user=ubuntu
ansible_ssh_private_key_file={sliver_key}
ansible_ssh_common_args='-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ProxyCommand="ssh -W [%h]:%p -i {bastion_key} -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null {bastion_user}@{bastion_host}"'
"""

Path("inventory.ini").write_text(inventory_text)
print("Wrote fabric-ansible/inventory.ini successfully.")