import ipaddress
from pathlib import Path
from fabrictestbed_extensions.fablib.fablib import FablibManager as fablib_manager

SLICE_NAME = "Alym-free-bet-rke2"
IMAGE = "default_ubuntu_22"
NODE_NAMES = ["node1", "node2", "node3"]
SUBNET = ipaddress.IPv4Network("192.168.1.0/24")

fablib = fablib_manager()

# 1. Define slice topology (3 nodes + isolated L2 network)
slice_obj = fablib.new_slice(name=SLICE_NAME)
net = slice_obj.add_l2network(name="rke2-vlan", subnet=SUBNET)

for name in NODE_NAMES:
    node = slice_obj.add_node(name=name, cores=4, ram=8, disk=40, image=IMAGE)
    iface = node.add_component(model="NIC_Basic", name="nic1").get_interfaces()[0]
    iface.set_mode("auto")
    net.add_interface(iface)

# 2. Submit and wait for nodes to boot and configure L2 IPs
print(f"Submitting slice '{SLICE_NAME}'...")
slice_obj.submit()
slice_obj.wait_ssh(timeout=600, interval=10)
slice_obj.post_boot_config()

# 3. Collect management IPs and 192.168.1.x VLAN IPs, then write inventory.ini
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
ansible_ssh_common_args='-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ProxyCommand="ssh -W %h:%p -i {bastion_key} -o StrictHostKeyChecking=no {bastion_user}@{bastion_host}"'
"""

Path("inventory.ini").write_text(inventory_text)
print("Wrote fabric-ansible/inventory.ini successfully.")