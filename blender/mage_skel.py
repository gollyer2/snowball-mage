"""Joints of the mage in the rest pose. Blender axes, metres. L is his left (+X); he faces -Y."""
import numpy as np


def V(*a):
    return np.array(a, float)


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


UPPER, LOWER, PALM = 0.220, 0.200, 0.090


def two_bone(a, c, la, lb, pole):
    """Middle joint of a two-bone chain from a to c, bent towards pole."""
    d = c - a
    L = np.linalg.norm(d)
    L2 = min(max(L, abs(la - lb) + 1e-4), la + lb - 1e-4)
    u = d / max(L, 1e-9)
    x = (la * la - lb * lb + L2 * L2) / (2 * L2)
    h = np.sqrt(max(la * la - x * x, 0))
    p = pole - u * (pole @ u)
    return a + u * x + unit(p) * h


# staff: stands upright on the ground at his right side
STAFF_X, STAFF_Y = -0.515, -0.255
GRIP = V(STAFF_X, STAFF_Y, 0.955)
CRYSTAL = V(STAFF_X, STAFF_Y, 1.735)
STAFF_TOP = 1.95

# right hand: fingers point forward and out, thumb up, palm towards the body
HR_Y = unit(V(-0.42, -0.9075, 0.0))
HR_T = V(0, 0, 1)
HR_D = np.cross(HR_Y, HR_T)              # back of the hand
GRIP_LOCAL = V(0.0, 0.070, -0.045)       # shaft centre in hand space (thumb side, along, back of the hand)
WR = GRIP - HR_Y * GRIP_LOCAL[1] - HR_D * GRIP_LOCAL[2]

SL, SR = V(0.215, 0.0, 1.085), V(-0.215, 0.0, 1.085)
ER = two_bone(SR, WR, UPPER, LOWER, V(-0.25, 0.50, -0.85))

EL = SL + UPPER * unit(V(0.60, -0.03, -0.80))
WL = EL + LOWER * unit(V(0.34, -0.42, -0.84))
HL_Y = unit(V(0.20, -0.36, -0.91))
_t = V(-0.30, -0.93, 0.20)
HL_T = unit(_t - HL_Y * (_t @ HL_Y))     # thumb points forward
HL_D = np.cross(HL_T, HL_Y)              # back of the hand, outward

HIPS_Z, SPINE_Z, CHEST_Z, NECK_Z, HEAD_Z = 0.600, 0.715, 0.865, 1.155, 1.250
HIP_L = V(0.108, 0.0, 0.575)
KNEE_L = V(0.121, -0.030, 0.335)
ANKLE_L = V(0.128, 0.008, 0.112)
TOE_OUT = 0.21
_f = V(np.sin(TOE_OUT), -np.cos(TOE_OUT), 0)
BALL_L = V(ANKLE_L[0], ANKLE_L[1], 0) + _f * 0.116 + V(0, 0, 0.042)
TIP_L = BALL_L + _f * 0.098
THIGH, SHIN = float(np.linalg.norm(KNEE_L - HIP_L)), float(np.linalg.norm(ANKLE_L - KNEE_L))


def mx(v):
    return v * V(-1, 1, 1)


def hand_axes(side):
    """Columns: thumb side, along the hand, back of the hand."""
    return (np.stack([HL_T, HL_Y, HL_D], 1), WL) if side == "L" else (np.stack([HR_T, HR_Y, HR_D], 1), WR)


def base_bones():
    """name -> (head, tail, parent, direction of the bone's Z axis)"""
    F, U = V(0, -1, 0), V(0, 0, 1)
    b = {}
    b["Root"] = (V(0, 0, 0), V(0, 0, 0.2), None, F)
    b["Hips"] = (V(0, 0, HIPS_Z), V(0, 0, SPINE_Z), "Root", F)
    b["Spine"] = (V(0, 0, SPINE_Z), V(0, 0, CHEST_Z), "Hips", F)
    b["Chest"] = (V(0, 0, CHEST_Z), V(0, 0, NECK_Z), "Spine", F)
    b["Neck"] = (V(0, 0, NECK_Z), V(0, 0, HEAD_Z), "Chest", F)
    b["Head"] = (V(0, 0, HEAD_Z), V(0, 0, 1.66), "Neck", F)
    for s, S, E, W in (("L", SL, EL, WL), ("R", SR, ER, WR)):
        M, w = hand_axes(s)
        k = V(1 if s == "L" else -1, 1, 1)
        b["Shoulder" + s] = (V(0.05, 0.0, 1.100) * k, S, "Chest", F)
        b["UpperArm" + s] = (S, E, "Shoulder" + s, F)
        b["LowerArm" + s] = (E, W, "UpperArm" + s, F)
        b["Hand" + s] = (W, W + M[:, 1] * PALM, "LowerArm" + s, M[:, 2])
        b["Fingers" + s] = (W + M[:, 1] * PALM, W + M[:, 1] * (PALM + 0.090), "Hand" + s, M[:, 2])
        th = w + M @ V(0.032, 0.030, -0.011)
        b["Thumb" + s] = (th, th + M @ (unit(V(0.72, 0.66, -0.22)) * 0.085), "Hand" + s, M[:, 2])
    for s in "LR":
        k = V(1 if s == "L" else -1, 1, 1)
        b["Thigh" + s] = (HIP_L * k, KNEE_L * k, "Hips", F)
        b["Shin" + s] = (KNEE_L * k, ANKLE_L * k, "Thigh" + s, F)
        b["Foot" + s] = (ANKLE_L * k, BALL_L * k, "Shin" + s, U)
        b["Toe" + s] = (BALL_L * k, TIP_L * k, "Foot" + s, U)
    b["Staff"] = (GRIP, CRYSTAL, "HandR", F)
    b["StaffTip"] = (CRYSTAL, CRYSTAL + V(0, 0, 0.12), "Staff", F)
    return b


# skirt of the coat: chain c at angle c * 45 degrees from the front, by the left side
SKIRT_Z = (0.655, 0.520, 0.385)
