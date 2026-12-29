"""Observe the local replay. No ROS command publishers or external services."""
import time
import rclpy
from teleexistence_interfaces.msg import MotionIntent, DispatchResult


def echo(*args):
    print(int(time.time() * 1000), *args, flush=True)


def on_intent(x):
    echo('motion', x.kind, x.name, x.target_id, x.gaze_mode, x.gaze_method)


def on_result(x):
    echo('result', x.status, x.sent_count)


rclpy.init()
node = rclpy.create_node('te_follow_monitor')
base = '/N2H/teleexistence/'
subs = [
    node.create_subscription(MotionIntent, base + 'motion', on_intent, 32),
    node.create_subscription(DispatchResult, base + 'result', on_result, 32),
]
end = time.monotonic() + 70
ready = False
try:
    while time.monotonic() < end:
        rclpy.spin_once(node, timeout_sec=.1)
        if all(node.count_publishers(s.topic_name) > 0 for s in subs):
            if not ready:
                ready = True
                echo('subscriptions', 'ready')
        elif ready:
            break
finally:
    node.destroy_node()
    rclpy.shutdown()
